/* ============ 世界锻造 · AI 引擎 Web Worker ============
   模型下载 + WASM 会话初始化 + 推理全部在后台线程执行，主线程 UI 永不卡死。
   消息协议：
   主→Worker  {cmd:'init', modelId, cachedHost} / {cmd:'analyze', text} / {cmd:'cancel'}
   Worker→主  {type:'progress',msg} / {type:'host',host} / {type:'ready'}
              {type:'result',items} / {type:'error',message} */

var LIB_URLS = [
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1',
  'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
  'https://unpkg.com/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://fastly.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://gcore.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://registry.npmmirror.com/@huggingface/transformers/3.4.1/files/dist/transformers.min.js'
];
var DOWNLOAD_HOSTS = [
  { name: 'ModelScope 国内源', host: 'https://modelscope.cn/models/', template: '{model}/resolve/master/' },
  { name: 'HuggingFace 主站', host: 'https://huggingface.co/', template: '{model}/resolve/{revision}/' },
  { name: 'hf-mirror 镜像', host: 'https://hf-mirror.com/', template: '{model}/resolve/{revision}/' }
];
var pipe = null;
var transformers = null, curModelId = '', curDevice = 'wasm';
/* WebGPU 在部分环境产生退化重复输出（transformers.js 内核数值问题）：
   运行期检测到即自动重建为 CPU 会话并重试当段，用户无感知 */
function looksDegenerate(t) {
  if (!t) return false;
  if (t.length > 3000) return true;
  var a = t.slice(0, 60), b = t.slice(60, 120);
  return a.length === 60 && a === b;
}
/* DeepSeek-R1 等推理模型先输出 <think>…</think> 思考链，剥离后再抽 JSON */
function stripThink(t) {
  return String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^<\/think>/i, '').trim();
}
/* 推理模型要为思考链预留 token 预算 */
function genTokens(base) { return /R1/i.test(curModelId) ? base + 512 : base; }

function post(m) { self.postMessage(m); }
/* onnxruntime-web 内存不足时抛出的 Emscripten abort 转成可读提示 */
function friendlyErr(err) {
  var msg = (err && err.message) || String(err);
  if (/Aborted/i.test(msg)) return '内存不足，模型加载失败（请关闭其他标签页/大页面释放内存后重试，或改用规则分析）';
  return msg;
}

function fetchTimeout(url, ms) {
  return new Promise(function (resolve, reject) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); reject(new Error('连接超时')); }, ms);
    fetch(url, { cache: 'no-store', signal: ctrl.signal }).then(function (r) {
      clearTimeout(timer);
      if (r.body) { try { r.body.cancel(); } catch (e) { /* ignore */ } }
      if (!r.ok) { reject(new Error('HTTP ' + r.status)); return; }
      resolve(r);
    }, function (e) { clearTimeout(timer); reject(e); });
  });
}

async function probeHost(entry, modelRepo) {
  var url = entry.host + entry.template
    .replace('{model}', modelRepo)
    .replace('{revision}', 'main') + 'config.json';
  try { await fetchTimeout(url, 6000); return true; } catch (e) { return false; }
}

async function loadLib() {
  var lastErr = null;
  for (var i = 0; i < LIB_URLS.length; i++) {
    try { return await import(LIB_URLS[i]); } catch (e) { lastErr = e; }
  }
  throw new Error('AI 引擎加载失败（所有 CDN 均不可达）：' + ((lastErr && lastErr.message) || '网络错误'));
}

function chunkText(text, maxCtx) {
  var segs = [];
  if (text.length > maxCtx) {
    for (var i = 0; i < text.length; i += maxCtx) segs.push(text.slice(i, i + maxCtx));
  } else segs = [text];
  return segs;
}

async function analyzeSegments(text) {
  var MAX_CTX = 2000;
  var segments = chunkText(text, MAX_CTX);
  var allResults = [];
  var deadline = Date.now() + 150000; /* 整体 150 秒兜底：生成中途用 InterruptableStoppingCriteria 硬中断 */
  for (var si = 0; si < segments.length; si++) {
    var remain = deadline - Date.now();
    if (remain <= 5000) {
      post({ type: 'progress', msg: '已达 150 秒兜底，停止生成（已解析 ' + allResults.length + ' 条）——慢设备可使用规则分析或云端 API' });
      break;
    }
    post({ type: 'progress', msg: '正在分析第 ' + (si + 1) + '/' + segments.length + ' 段…（兜底剩余 ' + Math.round(remain / 1000) + ' 秒）' });
    var messages = [
      { role: 'system', content: PR ? PR.localSys : '你是世界观设定分析助手。你只输出一个 JSON 数组，不输出任何其他文字、解释或代码块标记。' },
      { role: 'user', content: PR ? PR.localUser(segments[si]) : '从下面的文本中提取真实的世界实体并分类。类型只能是：角色、地点、阵营、物品、事件、其他。注意：文本中的章节标题、目录结构（如"第一章""编年史""总览""大事记""1.3 种族与语言""二、编年史"这类）不是世界实体，绝对不要为它们输出条目；只提取有实际内容描述的人物、地点、组织、物品与事件。' +
        '输出 JSON 数组，每个元素形如 {"name":"名称","type":"类型","body":"40字以内描述","tags":["标签"]}。\n\n文本：\n' + segments[si] }
    ];
    var genOpts = { max_new_tokens: genTokens(384), do_sample: false };
    try {
      if (transformers && transformers.InterruptableStoppingCriteria) {
        var stopper = new transformers.InterruptableStoppingCriteria();
        var cap = Math.min(remain - 2000, 90000); /* 单段最多 90 秒，且不越过整体兜底 */
        if (cap > 3000) {
          (function (s, ms) { setTimeout(function () { try { s.interrupt(); } catch (e) { /* ignore */ } }, ms); })(stopper, cap);
          genOpts.stopping_criteria = stopper;
        }
      }
    } catch (eSc) { /* stopping criteria 不可用则退回段间检查 */ }
    try {
      var output = await pipe(messages, genOpts);
      var gen = output[0].generated_text;
      var responseText = '';
      if (Array.isArray(gen) && gen.length && gen[gen.length - 1].content) responseText = String(gen[gen.length - 1].content);
      else if (typeof gen === 'string') responseText = gen;
      responseText = stripThink(responseText);
      /* WebGPU 输出退化 → 重建 CPU 会话并重试当段（模型权重走浏览器缓存，秒级） */
      if (curDevice === 'webgpu' && looksDegenerate(responseText)) {
        post({ type: 'progress', msg: 'WebGPU 输出异常，自动回退 CPU 模式…' });
        curDevice = 'wasm';
        pipe = await transformers.pipeline('text-generation', 'onnx-community/' + curModelId, { dtype: 'q4', device: 'wasm' });
        output = await pipe(messages, genOpts);
        gen = output[0].generated_text;
        responseText = '';
        if (Array.isArray(gen) && gen.length && gen[gen.length - 1].content) responseText = String(gen[gen.length - 1].content);
        else if (typeof gen === 'string') responseText = gen;
        responseText = stripThink(responseText);
      }
      var jsonMatch = responseText.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        var parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          parsed.forEach(function (item) {
            var validTypes = ['角色', '地点', '阵营', '物品', '事件', '其他'];
            if (!item.name || typeof item.name !== 'string') return;
            if (validTypes.indexOf(item.type) === -1) item.type = '其他';
            allResults.push({
              name: item.name.slice(0, 50), type: item.type,
              body: String(item.body || '').slice(0, 2000),
              tags: Array.isArray(item.tags) ? item.tags.slice(0, 10) : [],
              fields: item.fields || {}, _score: 3, _included: true
            });
          });
        }
      }
    } catch (e) { /* 单段失败跳过，继续下一段 */ }
  }
  return allResults.length > 0 ? allResults : null;
}

  /* 界面语言由主线程随 init 传入；英文时提示词换成英文，本地模型据此输出英文 */
  var PROMPTS_EN = {
    localSys: 'You are an assistant that analyzes worldbuilding settings. Output only one JSON array: no other text, no explanation, no code fences.',
    localUser: function (seg) {
      return 'Extract the real world entities from the text below and classify them. The type must be one of: character, place, faction, item, event, other. ' +
        'Headings and document structure (such as "Chapter One", "Chronicle", "Overview", "Timeline", "1.3 Peoples and Languages") are not world entities: never output an entry for them. Extract only characters, places, organizations, items and events that have real descriptive content. ' +
        'Output a JSON array whose elements look like {"name":"name","type":"type","body":"description under 40 words","tags":["tag"]}.\n\nText:\n' + seg;
    },
    mapSys: 'You plan the geography of a fictional world. Output only one JSON array: no other text, no explanation, no code fences.',
    mapUser: function (entries) {
      return 'For each world location entry below, decide where it belongs on a continent map. Output a JSON array whose elements look like {"name":"name","side":"north","coast":true,"terrain":"mountain"}. ' +
        'Rules: side must be one of north, south, east, west. Use north when the name or text says north, northern or northlands; south for south, southern or southlands; east for east or eastern; west for west or western. Leave side out when there is no direction information. ' +
        'Set coast to true when the name contains harbor, port, bay, sea, cove, reef, ferry or landing; otherwise false. ' +
        'Set terrain to mountain when the text mentions mountains, ridges, peaks, cliffs or a plateau; forest when it mentions woods or forest; desert when it mentions desert, sands or wasteland; otherwise plain.\n\nEntries:\n' + entries;
    }
  };
  var PR = null;

self.onmessage = async function (e) {
  var msg = e.data || {};
  if (msg.cmd === 'cancel') { self.close(); return; }

  if (msg.cmd === 'init') {
    PR = msg.lang === 'en' ? PROMPTS_EN : null;
    try {
      post({ type: 'progress', msg: '正在加载 AI 引擎…' });
      transformers = await loadLib();
      curModelId = msg.modelId;
      var modelRepo = 'onnx-community/' + msg.modelId;
      curDevice = msg.webgpu ? 'webgpu' : 'wasm';

      /* 下载源选择：优先主线程传来的 24h 缓存站点 */
      var host = null;
      if (msg.cachedHost) {
        for (var c = 0; c < DOWNLOAD_HOSTS.length; c++) {
          if (DOWNLOAD_HOSTS[c].host === msg.cachedHost && await probeHost(DOWNLOAD_HOSTS[c], modelRepo)) { host = DOWNLOAD_HOSTS[c]; break; }
        }
      }
      if (!host) {
        for (var i = 0; i < DOWNLOAD_HOSTS.length; i++) {
          post({ type: 'progress', msg: '正在连接模型下载源：' + DOWNLOAD_HOSTS[i].name + '…' });
          if (await probeHost(DOWNLOAD_HOSTS[i], modelRepo)) { host = DOWNLOAD_HOSTS[i]; break; }
        }
      }
      if (!host) throw new Error('所有模型下载源均无法连接，请检查网络后重试');
      post({ type: 'host', host: host.host });
      post({ type: 'progress', msg: '正在从 ' + host.name + ' 下载模型「' + msg.modelId + '」…（首次约 500MB，请耐心等待）' });

      transformers.env.remoteHost = host.host;
      transformers.env.remotePathTemplate = host.template;
      var deviceSpecs = msg.webgpu
        ? [{ device: 'webgpu', dtype: 'q4' }, { device: 'wasm', dtype: 'q4' }]
        : [{ device: 'wasm', dtype: 'q4' }];
      var lastPct = -1;
      var loaded2 = false, lastErr2 = null;
      for (var di = 0; di < deviceSpecs.length && !loaded2; di++) {
        try {
          post({ type: 'progress', msg: '正在以 ' + (deviceSpecs[di].device === 'webgpu' ? 'WebGPU' : 'CPU') + ' 模式加载…' });
          pipe = await transformers.pipeline('text-generation', modelRepo, {
            dtype: deviceSpecs[di].dtype, device: deviceSpecs[di].device,
            progress_callback: function (p) {
              if (p.status === 'progress' && p.total) {
                var pct = Math.round((p.loaded / p.total) * 100);
                if (pct !== lastPct) {
                  lastPct = pct;
                  post({ type: 'progress', msg: '下载模型中… ' + pct + '%（' + (p.loaded / 1048576).toFixed(1) + ' / ' + (p.total / 1048576).toFixed(1) + ' MB）' });
                }
              }
            }
          });
          curDevice = deviceSpecs[di].device;
          loaded2 = true;
        } catch (e2) {
          lastErr2 = e2;
          post({ type: 'progress', msg: (deviceSpecs[di].device === 'webgpu' ? 'WebGPU 加载失败，回退 CPU…' : 'CPU 加载失败') });
        }
      }
      if (!loaded2) throw lastErr2 || new Error('模型加载失败');
      post({ type: 'ready' });
    } catch (err) {
      post({ type: 'error', message: friendlyErr(err) });
    }
    return;
  }

  if (msg.cmd === 'mapplan') {
    try {
      if (!pipe) { post({ type: 'error', message: '模型尚未加载完成' }); return; }
      post({ type: 'progress', msg: 'AI 正在阅读世界条目、规划地图布局…' });
      var mpMessages = [
        { role: 'system', content: PR ? PR.mapSys : '你是架空世界地理规划师。你只输出一个 JSON 数组，不输出任何其他文字、解释或代码块标记。' },
        { role: 'user', content: PR ? PR.mapUser(msg.entries) : ('根据下面的世界地点条目，为每个地点规划它在大陆地图上的方位。输出 JSON 数组，每个元素形如 ' +
          '{"name":"名称","side":"north","coast":true,"terrain":"mountain"}。规则：side 只能是 north/south/east/west 之一，' +
          '正文或名称含北部/北境/北方/北麓则 north，南部/南境/南方则 south，东部/东境/东侧/东陲则 east，西部/西境/西侧/西陲则 west，' +
          '没有方位信息就不要包含 side 字段；名称含港/湾/海/礁/渡/埠则 coast 为 true，否则 false；' +
          '含山/岭/峰/崖/高原则 terrain 为 mountain，含林/森则 forest，含漠/沙/荒则 desert，其余为 plain。\n\n条目：\n' + msg.entries) }
      ];
      var mpOut = await pipe(mpMessages, { max_new_tokens: genTokens(900), do_sample: false });
      var mpGen = mpOut[0].generated_text;
      var mpText = '';
      if (Array.isArray(mpGen) && mpGen.length && mpGen[mpGen.length - 1].content) mpText = String(mpGen[mpGen.length - 1].content);
      else if (typeof mpGen === 'string') mpText = mpGen;
      mpText = stripThink(mpText);
      var mpMatch = mpText.match(/\[[\s\S]*\]/);
      var plan = [];
      if (mpMatch) {
        try {
          var mpParsed = JSON.parse(mpMatch[0]);
          if (Array.isArray(mpParsed)) plan = mpParsed;
        } catch (e) { /* JSON 解析失败则返回空规划，由规则兜底 */ }
      }
      post({ type: 'mapplan', plan: plan });
    } catch (err) {
      post({ type: 'error', message: friendlyErr(err) });
    }
    return;
  }

  if (msg.cmd === 'analyze') {
    try {
      if (!pipe) { post({ type: 'error', message: '模型尚未加载完成' }); return; }
      post({ type: 'result', items: await analyzeSegments(msg.text) });
    } catch (err) {
      post({ type: 'error', message: friendlyErr(err) });
    }
  }
};
