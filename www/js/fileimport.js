/* ============ 世界锻造 · 文档导入 + AI 自动识别分类 ============ */

WF.fileimport = (function () {

  /* ---------- 可选的 AI 模型列表 ---------- */
  var AI_MODELS = [
    { id: 'none', label: '仅规则分析（无需下载）', size: 0 },
    { id: 'Qwen2.5-0.5B-Instruct', label: 'Qwen2.5-0.5B-Instruct（可在电脑上勾选 WebGPU 加速）', size: 750 },
    { id: 'DeepSeek-R1-Distill-Qwen-1.5B-ONNX', label: 'DeepSeek-R1-Distill-Qwen-1.5B（推理型，生成含思考链，同机比 0.5B 更慢）', size: 1300 }
  ];

  var DEFAULT_MODEL = 'none';

  /* ---------- 模型配置存取 ---------- */
  async function getModelConfig() {
    var cfg = await WF.db.metaGet('aiModelConfig');
    if (!cfg) cfg = { modelId: DEFAULT_MODEL, downloaded: false };
    return cfg;
  }
  async function setModelConfig(cfg) {
    await WF.db.metaSet('aiModelConfig', cfg);
  }

  /* ---------- 中文关键词字典（规则分析用） ---------- */
  /* ---------- 规则分析核心已抽取至 analyze-core.js（主线程 / Worker 共用） ----------
   ruleAnalyze/filterNonGeo/mergeItems/normName/isNonGeoName 均为委托桩。 */
function ruleAnalyze(text) { return WFAnalyze.ruleAnalyze(text, Object.keys(WF.typeMirror || {})); }
function filterNonGeo(items) { return WFAnalyze.filterNonGeo(items); }
function mergeItems(items) { return WFAnalyze.mergeItems(items); }
function normName(n) { return WFAnalyze.normName(n); }
function isNonGeoName(n) { return WFAnalyze.isNonGeoName(n); }


  /* ---------- AI 语义分析（Transformers.js） ---------- */
  /* 提示词。英文界面用英文提示词，模型据此输出英文条目；类型仍由 typeMap 换成内置类型 */
  var PR = (typeof WF !== 'undefined' && WF.lang && WF.lang !== 'zh') ? {
    cloudSys: 'Output only a JSON array. Extract the characters, places, organizations, items, events, languages, religions, power systems, professions and other proper names and system settings that appear in the text. Each element has name, type, body and tags. type must be one of: character, place, faction, item, event, language, religion, magic, knowledge, profession, currency, nature, species, civilization, society, other. Keep body under 60 words with only the core facts. If the entity has a clear relationship to another entity, add a relations array of up to 3 items shaped {"target":"other name","label":"short phrase such as enemies / master and apprentice / part of / father and son"}. Leave relations out when unsure. Return an empty array only when there is nothing to extract.',
    cloudUser: function (chunk) { return 'Extract the entities from this text:\n' + chunk; },
    testSys: 'Output only a JSON array.',
    testUser: 'Connection test. Output [{"name":"test entry","type":"other","body":"connection ok"}]',
    localSys: 'You are an assistant that analyzes worldbuilding settings. Output only one JSON array: no other text, no explanation, no code fences.',
    localUser: function (seg) {
      return 'Extract the real world entities from the text below and classify them. The type must be one of: character, place, faction, item, event, religion, power system, language, other. ' +
        'Headings and document structure (such as "Chapter One", "Chronicle", "Overview", "Timeline", "1.3 Peoples and Languages", "II. Chronicle") are not world entities: never output an entry for them. Extract only characters, places, organizations, items and events that have real descriptive content. ' +
        'Output a JSON array whose elements look like {"name":"name","type":"type","body":"description under 40 words","tags":["tag"]}.\n\nText:\n' + seg;
    }
  } : null;

  var _aiLoading = false;

  /* AI 引擎（transformers.js）的多 CDN 加载链 */
  var _lib = null;
  var LIB_URLS = [
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1',
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://unpkg.com/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://fastly.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://gcore.jsdelivr.net/npm/@huggingface/transformers@3.4.1/dist/transformers.min.js',
    'https://registry.npmmirror.com/@huggingface/transformers/3.4.1/files/dist/transformers.min.js'
  ];
  async function loadTransformersLib() {
    if (_lib) return _lib;
    var lastErr = null;
    for (var i = 0; i < LIB_URLS.length; i++) {
      try {
        _lib = await import(LIB_URLS[i]);
        return _lib;
      } catch (e) {
        lastErr = e;
        console.warn('AI 引擎 CDN 加载失败:', LIB_URLS[i], e);
      }
    }
    throw new Error('AI 引擎加载失败（所有 CDN 均不可达）：' + ((lastErr && lastErr.message) || '网络错误'));
  }

  /* 模型下载源：按序探测，自动选择可用站点（国内网络 HuggingFace 主站通常不可达，ModelScope 可直连） */
  var DOWNLOAD_HOSTS = [
    { name: 'ModelScope 国内源', host: 'https://modelscope.cn/models/', template: '{model}/resolve/master/' },
    { name: 'HuggingFace 主站', host: 'https://huggingface.co/', template: '{model}/resolve/{revision}/' },
    { name: 'hf-mirror 镜像', host: 'https://hf-mirror.com/', template: '{model}/resolve/{revision}/' }
  ];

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
    try {
      await fetchTimeout(url, 6000);
      return true;
    } catch (e) {
      console.warn('下载源探测失败:', entry.name, e.message);
      return false;
    }
  }

  async function pickHost(modelRepo, onProgress) {
    /* 24 小时内记住的站点直接复用，避免每次都探测 */
    var cached = null;
    try { cached = await WF.db.metaGet('aiModelHost'); } catch (e) { /* ignore */ }
    if (cached && cached.host && (Date.now() - cached.ts) < 86400000) {
      for (var c = 0; c < DOWNLOAD_HOSTS.length; c++) {
        if (DOWNLOAD_HOSTS[c].host === cached.host) return DOWNLOAD_HOSTS[c];
      }
    }
    for (var i = 0; i < DOWNLOAD_HOSTS.length; i++) {
      if (onProgress) onProgress('正在连接模型下载源：' + DOWNLOAD_HOSTS[i].name + '…');
      if (await probeHost(DOWNLOAD_HOSTS[i], modelRepo)) {
        try { await WF.db.metaSet('aiModelHost', { host: DOWNLOAD_HOSTS[i].host, ts: Date.now() }); } catch (e) { /* ignore */ }
        return DOWNLOAD_HOSTS[i];
      }
    }
    throw new Error('所有模型下载源均无法连接，请检查网络后重试');
  }

  async function loadAIModel(modelId, onProgress) {
    if (_aiPipeline) return _aiPipeline;
    if (_aiLoading) return null;
    _aiLoading = true;

    try {
      if (onProgress) onProgress('正在加载 AI 引擎…');
      var transformers = await loadTransformersLib();
      var modelRepo = 'onnx-community/' + modelId;

      var host = await pickHost(modelRepo, onProgress);
      if (onProgress) onProgress('正在从 ' + host.name + ' 下载模型「' + modelId + '」…（首次约 500MB，请耐心等待）');

      /* 设备选择：默认 WASM/q4（输出可靠）。用户勾选 WebGPU 加速时优先 GPU，
         加载失败自动回退 CPU；运行期输出退化（重复文本）由 Worker 内检测自动切换。 */
      var webgpuOn = false;
      try { webgpuOn = !!(await getModelConfig()).webgpu; } catch (e) { /* ignore */ }
      var deviceOpts = webgpuOn
        ? [{ device: 'webgpu', dtype: 'q4' }, { device: 'wasm', dtype: 'q4' }]
        : [{ device: 'wasm', dtype: 'q4' }];

      var lastErr = null;
      var loaded = false;
      var lastPct = -1;
      /* 首选站点失败时自动换下一个站点重试一次 */
      for (var attempt = 0; attempt < DOWNLOAD_HOSTS.length && !loaded; attempt++) {
        transformers.env.remoteHost = host.host;
        transformers.env.remotePathTemplate = host.template;
        /* 同一站点先试 GPU 再试 CPU；全部失败才换站点 */
        for (var di = 0; di < deviceOpts.length; di++) {
          var devOpt = deviceOpts[di];
          try {
            if (onProgress) onProgress('正在以 ' + (devOpt.device === 'webgpu' ? 'WebGPU' : 'CPU') + ' 模式加载「' + modelId + '」…');
            _aiPipeline = await transformers.pipeline(
              'text-generation',
              modelRepo,
              {
                dtype: devOpt.dtype,
                device: devOpt.device,
                progress_callback: function (p) {
                  /* 按整数百分比节流：transformers 每下载块都回调，逐条上报会刷屏 */
                  if (onProgress && p.status === 'progress' && p.total) {
                    var pct = Math.round((p.loaded / p.total) * 100);
                    if (pct !== lastPct) {
                      lastPct = pct;
                      onProgress('下载模型中… ' + pct + '%（' + (p.loaded / 1048576).toFixed(1) + ' / ' + (p.total / 1048576).toFixed(1) + ' MB）');
                    }
                  }
                }
              }
            );
            loaded = true;
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            console.error('模型加载失败（' + host.name + ' / ' + devOpt.device + '）:', err);
            _aiPipeline = null;
            if (onProgress && devOpt.device === 'webgpu') {
              onProgress('WebGPU 加载失败，回退到 CPU 模式…');
            }
          }
        }
        if (!loaded) {
          /* 失效站点从记忆中清除，换下一个 */
          try {
            var mh = await WF.db.metaGet('aiModelHost');
            if (mh && mh.host === host.host) await WF.db.metaSet('aiModelHost', { host: '', ts: 0 });
          } catch (e) { /* ignore */ }
          var idx = DOWNLOAD_HOSTS.indexOf(host);
          if (idx === -1 || idx >= DOWNLOAD_HOSTS.length - 1) break;
          host = DOWNLOAD_HOSTS[idx + 1];
          if (onProgress) onProgress('当前下载源失败，切换到：' + host.name);
        }
      }
      if (!_aiPipeline) throw lastErr || new Error('模型加载失败');

      var cfg = await getModelConfig();
      cfg.downloaded = true;
      await setModelConfig(cfg);

      return _aiPipeline;
    } catch (err) {
      console.error('AI 模型加载失败:', err);
      _aiPipeline = null;
      throw err;
    } finally {
      _aiLoading = false;
    }
  }

  /* ---------- AI 引擎 Web Worker 桥接：下载/推理在后台线程，主线程不卡死 ---------- */
  var _aiWorker = null;      /* 常驻 Worker：analyze / mapplan 复用，免重复 WASM 初始化 */
  var _aiWorkerModel = null;
  var _aiOp = null;          /* 当前操作的回调槽 */
  var _aiProgress = null;
  var _aiLastMsgTs = 0;      /* 最近一次 worker 消息时间（挂起看门狗用） */

  function aiWorkerMsg(e) {
    _aiLastMsgTs = Date.now();
    var m = e.data || {};
    if (m.type === 'progress') { if (_aiProgress) _aiProgress(m.msg); }
    else if (m.type === 'host') { WF.db.metaSet('aiModelHost', { host: m.host, ts: Date.now() }).catch(function () { /* ignore */ }); }
    else if (m.type === 'ready') {
      getModelConfig().then(function (cfg) { cfg.downloaded = true; return setModelConfig(cfg); }).catch(function () { /* ignore */ })
        .then(function () {
          if (_aiOp && _aiOp.onReady) { var f = _aiOp.onReady; _aiOp.onReady = null; _aiOp.onReadyReject = null; f(); }
        });
    }
    else if (m.type === 'result' || m.type === 'mapplan') {
      if (_aiOp && _aiOp.resolve) {
        var r = _aiOp.resolve; _aiOp.resolve = _aiOp.reject = null;
        r(m.type === 'result' ? m.items : m.plan);
      }
    }
    else if (m.type === 'error') {
      if (_aiOp && _aiOp.reject) { var j = _aiOp.reject; _aiOp.resolve = _aiOp.reject = null; j(new Error(m.message)); }
      else if (_aiOp && _aiOp.onReadyReject) { var j2 = _aiOp.onReadyReject; _aiOp = null; j2(new Error(m.message)); }
    }
  }

  function ensureAIWorker(modelId, onProgress, webgpuOverride) {
    _aiProgress = onProgress || null;
    if (_aiWorker && _aiWorkerModel === modelId) return Promise.resolve(_aiWorker);
    if (_aiWorker) { try { _aiWorker.terminate(); } catch (e) { /* ignore */ } _aiWorker = null; _aiWorkerModel = null; }
    return new Promise(function (resolve, reject) {
      var w;
      try { w = new Worker(WF.workerUrl('js/aiworker.js')); } catch (e) { reject(e); return; }
      _aiWorker = w; _aiWorkerModel = modelId;
      _aiOp = { onReady: function () { resolve(w); }, onReadyReject: reject };
      w.onmessage = aiWorkerMsg;
      w.onerror = function (e) {
        if (_aiOp && _aiOp.onReadyReject) { var j = _aiOp.onReadyReject; _aiOp = null; j(new Error(e.message || 'AI 引擎初始化失败')); }
      };
      Promise.all([WF.db.metaGet('aiModelHost').catch(function () { return null; }), getModelConfig().catch(function () { return null; })]).then(function (rs) {
        var c = rs[0], cfg2 = rs[1];
        w.postMessage({ cmd: 'init', modelId: modelId, lang: WF.lang, cachedHost: (c && c.host) || '', webgpu: webgpuOverride !== undefined ? !!webgpuOverride : !!(cfg2 && cfg2.webgpu) });
      });
    });
  }

  function aiRun(modelId, cmdMsg, onProgress, webgpuOverride) {
    return ensureAIWorker(modelId, onProgress, webgpuOverride).then(function (w) {
      return new Promise(function (resolve, reject) {
        /* Worker 硬崩溃（WebGPU 设备丢失等）→ onerror；假死 → 180 秒无消息看门狗。
           两者都 reject，上层自动回退 CPU 重试或规则分析 */
        _aiOp = {
          resolve: function (v) { clearInterval(wd); _aiOp = null; resolve(v); },
          reject: function (e) { clearInterval(wd); _aiOp = null; reject(e); }
        };
        w.onerror = function (e) {
          if (_aiOp && _aiOp.reject) { var j = _aiOp.reject; _aiOp = null; j(new Error('AI 引擎异常退出：' + ((e && e.message) || 'Worker/WebGPU 崩溃'))); }
          try { w.terminate(); } catch (e2) { /* ignore */ }
          _aiWorker = null; _aiWorkerModel = null;
        };
        var wd = setInterval(function () {
          if (!_aiOp) { clearInterval(wd); return; }
          if (_aiLastMsgTs && Date.now() - _aiLastMsgTs > 180000) {
            clearInterval(wd);
            try { w.terminate(); } catch (e2) { /* ignore */ }
            _aiWorker = null; _aiWorkerModel = null;
            var j = _aiOp.reject; _aiOp = null;
            if (j) j(new Error('AI 推理 180 秒无响应（可能 WebGPU 崩溃或设备过慢）'));
          }
        }, 5000);
        _aiLastMsgTs = Date.now();
        w.postMessage(cmdMsg);
      });
    });
  }

  function aiCancel() {
    if (_aiOp) {
      var j = _aiOp.reject || _aiOp.onReadyReject;
      _aiOp = null;
      if (j) j(new Error('已取消'));
    }
    if (_aiWorker) {
      try { _aiWorker.postMessage({ cmd: 'cancel' }); _aiWorker.terminate(); } catch (e) { /* ignore */ }
      _aiWorker = null; _aiWorkerModel = null;
    }
  }

  function aiAnalyzeViaWorker(text, modelId, onProgress, webgpuOverride) {
    return aiRun(modelId, { cmd: 'analyze', text: text }, onProgress, webgpuOverride);
  }

  /* AI 地图布局规划：返回 [{name, side?, coast?, terrain?}]，失败返回 null */
  function aiMapPlan(entriesText, modelId, onProgress) {
    return aiRun(modelId, { cmd: 'mapplan', entries: entriesText }, onProgress);
  }

  /* ---------- 云端 API 分析：OpenAI 兼容 chat/completions ---------- */
  var cloudControllers = new Set(); /* 并行分段请求各自的控制器，取消时全部中止 */
  function cloudEndpoint(baseUrl) {
    var raw = String(baseUrl || '').trim();
    if (!raw) throw new Error('请填写 API 地址');
    if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
    var u;
    try { u = new URL(raw); } catch (e) { throw new Error('API 地址格式无效'); }
    u.hash = ''; u.search = '';
    var path = u.pathname.replace(/\/+$/, '');
    if (/\/chat\/completions$/i.test(path)) return u.origin + path;
    if (/\/v\d+\/?$/i.test(path)) return u.origin + path + '/chat/completions';
    if (/api\.openai\.com$/i.test(u.hostname) && !/\/v\d+/i.test(path)) path += '/v1';
    return u.origin + path + '/chat/completions';
  }
  function cloudError(error) {
    if (error && error.name === 'AbortError') return new Error('云端请求已取消或超时');
    var msg = String(error && error.message || error || '未知错误');
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return new Error('浏览器无法连接 API。检查网络、HTTPS 地址及服务商 CORS 跨域设置；此错误也可能来自 DNS/TLS 或服务商不可用。');
    return error instanceof Error ? error : new Error(msg);
  }
  async function cloudRequest(cfg, messages, onProgress, timeoutMs, maxTokens) {
    var endpoint = cloudEndpoint(cfg.baseUrl);
    if (!cfg.apiKey) throw new Error('请填写 API Key');
    if (!String(cfg.model || '').trim()) throw new Error('请填写模型名');
    var controller = new AbortController();
    cloudControllers.add(controller);
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs || 60000);
    try {
      var isDesktopLocal = typeof location !== 'undefined' && /^(https?:\/\/)(127\.0\.0\.1|localhost)(:\d+)?$/i.test(location.origin);
      var isAndroid = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
      var localProxy = isDesktopLocal && !isAndroid;
      var requestUrl = localProxy ? '/api/cloud-proxy' : endpoint;
      var requestBody = localProxy
        ? { baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, model: cfg.model, messages: messages, temperature: 0.2 }
        : { model: cfg.model, messages: messages, temperature: 0.2 };
      if (maxTokens) requestBody.max_tokens = maxTokens;
      var requestHeaders = { 'Content-Type': 'application/json' };
      if (!localProxy) requestHeaders.Authorization = 'Bearer ' + cfg.apiKey;
      onProgress && onProgress('请求已发送至 ' + new URL(endpoint).host + '，等待模型返回…');
      var cap = window.Capacitor;
      var nativeHttp = cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform() &&
        typeof cap.isPluginAvailable === 'function' && cap.isPluginAvailable('CapacitorHttp');
      var resp;
      if (nativeHttp) {
        var nativeResponse = await new Promise(function (resolve, reject) {
          var settled = false;
          function finish(error, value) {
            if (settled) return;
            settled = true;
            controller.signal.removeEventListener('abort', onAbort);
            if (error) reject(error); else resolve(value);
          }
          function onAbort() {
            var error = new Error('云端请求已取消或超时');
            error.name = 'AbortError';
            finish(error);
          }
          controller.signal.addEventListener('abort', onAbort);
          if (controller.signal.aborted) { onAbort(); return; }
          /* CapacitorHttp 无物理 cancel；仅立即结束调用方等待并丢弃迟到结果。
             原生在途请求及服务端处理仍可能继续，直到完成或超时。 */
          try {
            var http = cap.Plugins && cap.Plugins.CapacitorHttp;
            if (!http && typeof cap.registerPlugin === 'function') http = cap.registerPlugin('CapacitorHttp');
            Promise.resolve(http.request({ url: endpoint, method: 'POST', headers: requestHeaders,
              data: requestBody, responseType: 'json', connectTimeout: 15000, readTimeout: timeoutMs || 60000 }))
              .then(function (value) { finish(null, value); }, function () { finish(new Error('原生云端请求失败，请检查网络、HTTPS 地址及服务商状态')); });
          } catch (eNative) { finish(new Error('原生云端请求失败，请检查网络、HTTPS 地址及服务商状态')); }
        });
        if (controller.signal.aborted) {
          var abortError = new Error('云端请求已取消或超时');
          abortError.name = 'AbortError';
          throw abortError;
        }
        var status = Number(nativeResponse && nativeResponse.status) || 0;
        resp = { ok: status >= 200 && status < 300, status: status, statusText: '', json: function () {
          try { return typeof nativeResponse.data === 'string' ? JSON.parse(nativeResponse.data) : nativeResponse.data; }
          catch (eJson) { throw new Error('云端 API 返回的 JSON 格式无效'); }
        } };
      } else {
        resp = await fetch(requestUrl, { method: 'POST', signal: controller.signal,
          headers: requestHeaders, body: JSON.stringify(requestBody) });
      }
      if (!resp.ok) {
        var hints = { 401: 'API Key 无效或已过期', 403: 'Key 无权限访问该模型', 404: 'API 路径或模型不存在，请检查地址是否包含正确版本路径', 429: '请求频率或额度受限，请稍后重试并检查余额' };
        throw new Error('云端 API ' + resp.status + '：' + (hints[resp.status] || (resp.statusText || '请求失败')));
      }
      return await resp.json();
    } catch (e) { if (nativeHttp && e && e.name === 'AbortError') throw e; throw cloudError(e); }
    finally { clearTimeout(timer); cloudControllers.delete(controller); }
  }
  function cloudContent(data) {
    var content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (Array.isArray(content)) content = content.map(function (p) { return p.text || ''; }).join('');
    if (typeof content !== 'string' || !content.trim()) throw new Error('模型未返回分析内容，请检查模型名和服务商响应格式');
    var text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    var start = text.indexOf('['), end = text.lastIndexOf(']');
    if (start < 0 || end < start) throw new Error('模型返回内容不是 JSON 数组；可缩短文本或换用支持 JSON 输出的模型');
    var parsed;
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch (eParse) {
      /* 输出被 max_tokens 截断时修复：丢弃末尾不完整对象，闭合为数组 */
      var inner = text.slice(start + 1);
      var lastBrace = inner.lastIndexOf('}');
      if (lastBrace > 0) {
        try { parsed = JSON.parse('[' + inner.slice(0, lastBrace + 1) + ']'); } catch (eRepair) { parsed = null; }
      } else parsed = null;
      if (!parsed) throw new Error('模型返回的 JSON 格式损坏，请重试或换用其他模型');
    }
    if (!Array.isArray(parsed)) throw new Error('模型返回格式错误：应为 JSON 数组');
    var items = [], typeMap = {
      character: '角色', person: '角色', character_role: '角色',
      place: '地点', location: '地点', city: '地点', region: '地点',
      faction: '阵营', organization: '阵营', group: '阵营', cult: '阵营',
      item: '物品', object: '物品', artifact: '物品',
      event: '事件', other: '其他',
      language: '语言', lang: '语言',
      religion: '信仰', faith: '信仰', belief: '信仰', deity: '信仰',
      magic: '力量体系', power_system: '力量体系', powersystem: '力量体系', power: '力量体系',
      knowledge: '知识',
      profession: '职业', occupation: '职业',
      currency: '货币', economy: '货币',
      nature: '自然', ecology: '自然',
      species: '物种', race: '物种',
      civilization: '文明', culture: '文明',
      society: '社会'
    };
    var validTypes = ['角色', '地点', '阵营', '物品', '事件', '其他', '货币', '自然', '物种', '文明', '社会', '信仰', '力量体系', '知识', '职业', '语言'];
    parsed.forEach(function (item) {
      if (!item || typeof item.name !== 'string' || !item.name.trim()) return;
      var normalizedType = String(item.type || '').trim().toLowerCase().replace(/[\\s-]+/g, '_');
      if (typeMap[normalizedType]) item.type = typeMap[normalizedType];
      if (validTypes.indexOf(item.type) === -1) item.type = '其他';
      var rels = Array.isArray(item.relations) ? item.relations.filter(function (r) {
        return r && typeof r.target === 'string' && r.target.trim() && typeof r.label === 'string' && r.label.trim();
      }).slice(0, 5).map(function (r) { return { target: r.target.slice(0, 50), label: r.label.slice(0, 20) }; }) : [];
      items.push({ name: item.name.slice(0, 50), type: item.type, body: String(item.body || '').slice(0, 2000),
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 10) : [], fields: item.fields || {}, rels: rels,
        _score: 3, _included: true });
    });
    if (!items.length) throw new Error('模型未识别出有效条目');
    return filterNonGeo(mergeItems(items));
  }
  async function cloudAnalyze(text, onProgress, cfgOverride) {
    var cfg = cfgOverride || await WF.db.metaGet('cloudApiConfig');
    if (!cfg || !cfg.baseUrl || !cfg.apiKey) throw new Error('尚未配置云端 API（设置 → ☁️ 云端 API 分析）');
    var MAXC = 1800;
    var chunks = [];
    for (var pos = 0; pos < text.length; pos += MAXC) chunks.push(text.slice(pos, pos + MAXC));
    /* 并发流水线：多路并行请求大幅缩短总耗时；每段失败自动重试一次 */
    var CONC = Math.min(3, Math.max(1, chunks.length));
    var results = new Array(chunks.length);
    var failed = [];
    var canceled = false;
    var doneCount = 0, nextIdx = 0;
    var startedAt = Date.now();
    function report() {
      if (!onProgress) return;
      var elapsedS = Math.round((Date.now() - startedAt) / 1000);
      var avgS = doneCount ? (Date.now() - startedAt) / doneCount / 1000 : 0;
      var remainS = Math.max(0, Math.round((chunks.length - doneCount) * avgS / CONC));
      onProgress('云端分析：已完成 ' + doneCount + '/' + chunks.length + ' 段 · 进行中 ' +
        Math.min(CONC, chunks.length - doneCount) + ' 路 · 已用 ' + elapsedS + ' 秒' +
        (doneCount ? ' · 预计还需 ' + remainS + ' 秒' : ''));
    }
    report();
    async function worker() {
      while (!canceled) {
        var ci = nextIdx++;
        if (ci >= chunks.length) return;
        var messages = [
          { role: 'system', content: PR ? PR.cloudSys : '只输出 JSON 数组，提取文本中出现的人物、地点、组织、物品、事件、语言、信仰、力量体系、职业等专名与体系设定。每个元素包含 name、type、body、tags。type 使用 character、place、faction、item、event、language、religion、magic、knowledge、profession、currency、nature、species、civilization、society 或 other。body 控制在 60 字以内，只写核心信息，不要长篇展开。若该实体与其他实体有明确关系，给元素加 relations 数组，每项 {"target":"对方名称","label":"关系短语如 敌对/师徒/隶属/父子"}，最多 3 项，不确定就省略。没有可提取内容时才返回空数组。' },
          { role: 'user', content: PR ? PR.cloudUser(chunks[ci]) : '请从以下文本提取实体：\n' + chunks[ci] }
        ];
        var lastErr = null;
        for (var attempt = 0; attempt < 2 && !canceled; attempt++) {
          try {
            var data = await cloudRequest(cfg, messages, null, 90000, 3000);
            results[ci] = cloudContent(data);
            lastErr = null;
            break;
          } catch (eChunk) {
            lastErr = eChunk;
            if (/已取消/.test(eChunk.message || '')) { canceled = true; return; }
            if (attempt < 1) await new Promise(function (r) { setTimeout(r, /429/.test(eChunk.message || '') ? 3000 : 1200); });
          }
        }
        if (!results[ci] && lastErr) failed.push({ idx: ci, err: lastErr });
        doneCount++;
        report();
      }
    }
    var workers = [];
    for (var w = 0; w < CONC; w++) workers.push(worker());
    await Promise.all(workers);
    if (canceled) throw new Error('已取消');
    if (failed.length) {
      var idxs = failed.map(function (f) { return f.idx + 1; }).join('、');
      throw new Error('第 ' + idxs + ' 段分析失败（已自动重试）：' + (failed[0].err && failed[0].err.message || '未知错误'));
    }
    var all = [];
    for (var ri = 0; ri < results.length; ri++) all = all.concat(results[ri] || []);
    if (!all.length) throw new Error('云端接口已连接，但模型没有返回可导入的有效条目');
    return filterNonGeo(mergeItems(all));
  }
  async function cloudTestConfig(cfg, onProgress) {
    var data = await cloudRequest(cfg, [
      { role: 'system', content: PR ? PR.testSys : '只输出 JSON 数组。' },
      { role: 'user', content: PR ? PR.testUser : '测试连接。请输出 [{"name":"测试条目","type":"其他","body":"连接正常"}]' }
    ], onProgress, 45000, 256);
    cloudContent(data);
    return true;
  }
  function cloudCancel() {
    cloudControllers.forEach(function (c) { try { c.abort(); } catch (eC) { /* ignore */ } });
    cloudControllers.clear();
  }


  async function aiAnalyze(text, modelId, onProgress) {
    /* 手机：本地 750MB 模型会超出 WebView 内存导致闪退——自动改走云端 API（未配置则提示） */
    const IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    if (IS_MOBILE) {
      try {
        var cc = await WF.db.metaGet('cloudApiConfig');
        if (cc && cc.baseUrl && cc.apiKey) return await cloudAnalyze(text, onProgress);
      } catch (e) { if (/已取消/.test(e.message)) throw e; }
      throw new Error('手机设备请配置云端 API（设置 → ☁️ 云端 API 分析）后使用 AI 分析，或使用规则分析');
    }
    var items;
    /* 桌面：现代内核后台线程执行，UI 全程可交互、可取消 */
    if (typeof Worker !== 'undefined') {
      var webgpuOn = false;
      try { webgpuOn = !!(await getModelConfig()).webgpu; } catch (e) { /* ignore */ }
      try {
        items = await aiAnalyzeViaWorker(text, modelId, onProgress, webgpuOn);
      } catch (eW) {
        /* WebGPU 崩溃/异常 → 自动改用 CPU 重试一轮（并记住偏好，下次直接 CPU） */
        if (webgpuOn && !/已取消/.test(eW.message || '')) {
          if (onProgress) onProgress('WebGPU 异常，自动改用 CPU 模式重试…');
          try { var cfgFix = await getModelConfig(); cfgFix.webgpu = false; await setModelConfig(cfgFix); } catch (e2) { /* ignore */ }
          items = await aiAnalyzeViaWorker(text, modelId, onProgress, false);
        } else throw eW;
      }
    } else {
      /* 极旧内核无 Worker：回退主线程执行（功能可用，下载期间界面会卡顿） */
      items = await aiAnalyzeMain(text, modelId, onProgress);
    }
    /* 跨分段同名角色合并 + 章节标题过滤 */
    return items ? filterNonGeo(mergeItems(items)) : items;
  }

  async function aiAnalyzeMain(text, modelId, onProgress) {
    var pipe = await loadAIModel(modelId, onProgress);
    if (!pipe) return null;

    var MAX_CTX = 2000;
    var segments = [];
    if (text.length > MAX_CTX) {
      for (var i = 0; i < text.length; i += MAX_CTX) {
        segments.push(text.slice(i, i + MAX_CTX));
      }
    } else {
      segments = [text];
    }

    var allResults = [];
    for (var si = 0; si < segments.length; si++) {
      if (onProgress) onProgress('正在分析第 ' + (si + 1) + '/' + segments.length + ' 段…');

      /* 用 messages 格式触发 Instruct 模型的 ChatML 模板（裸文本 prompt 会导致输出失控） */
      var messages = [
        { role: 'system', content: PR ? PR.localSys : '你是世界观设定分析助手。你只输出一个 JSON 数组，不输出任何其他文字、解释或代码块标记。' },
        { role: 'user', content: PR ? PR.localUser(segments[si]) : '从下面的文本中提取真实的世界实体并分类。类型只能是：角色、地点、阵营、物品、事件、信仰、力量体系、语言、其他。注意：文本中的章节标题、目录结构（如"第一章""编年史""总览""大事记""1.3 种族与语言""二、编年史"这类）不是世界实体，绝对不要为它们输出条目；只提取有实际内容描述的人物、地点、组织、物品与事件。' +
          '输出 JSON 数组，每个元素形如 {"name":"名称","type":"类型","body":"40字以内描述","tags":["标签"]}。\n\n文本：\n' + segments[si] }
      ];

      try {
        var output = await pipe(messages, { max_new_tokens: 512, do_sample: false });
        var gen = output[0].generated_text;
        /* messages 调用返回结构化数组，取 assistant 回复 */
        var responseText = '';
        if (Array.isArray(gen) && gen.length && gen[gen.length - 1].content) {
          responseText = String(gen[gen.length - 1].content);
        } else if (typeof gen === 'string') {
          responseText = gen;
        }
        responseText = responseText.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^<\/think>/i, '').trim();

        var jsonMatch = responseText.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          var parsed = JSON.parse(jsonMatch[0]);
          if (Array.isArray(parsed)) {
            parsed.forEach(function (item) {
              var validTypes = ['角色', '地点', '阵营', '物品', '事件', '其他', '信仰', '力量体系', '语言'];
              if (!item.name || typeof item.name !== 'string') return;
              if (validTypes.indexOf(item.type) === -1) item.type = '其他';
              allResults.push({
                name: item.name.slice(0, 50),
                type: item.type,
                body: String(item.body || '').slice(0, 2000),
                tags: Array.isArray(item.tags) ? item.tags.slice(0, 10) : [],
                fields: item.fields || {},
                _score: 0,
                _included: true
              });
            });
          }
        }
      } catch (e) {
        console.warn('AI 分析第 ' + si + ' 段出错:', e);
      }
    }

    return allResults.length > 0 ? allResults : null;
  }

  /* ---------- 文件读取 ---------- */
  async function readFileContent(file) {
    var ext = file.name.split('.').pop().toLowerCase();
    var text = '';

    if (ext === 'docx') {
      /* 按需懒加载 mammoth（627KB，仅在真正导入 .docx 时加载） */
      if (typeof mammoth === 'undefined') {
        if (!window.__mammothLoading) {
          window.__mammothLoading = new Promise(function (res, rej) {
            const sc = document.createElement('script');
            sc.src = 'js/mammoth.min.js';
            sc.onload = res;
            sc.onerror = function () { rej(new Error('mammoth.js 加载失败')); };
            document.head.appendChild(sc);
          });
        }
        await window.__mammothLoading;
      }
      var buf = await file.arrayBuffer();
      /* 用 convertToHtml 保留标题结构，再转换为 Markdown 格式 */
      var htmlResult = await mammoth.convertToHtml({ arrayBuffer: buf });
      text = htmlToMarkdown(htmlResult.value);
    } else if (ext === 'txt' || ext === 'md') {
      text = await file.text();
    } else {
      throw new Error('不支持的文件格式：.' + ext + '，请选择 .docx / .txt / .md 文件');
    }

    return text;
  }

  /* 将 HTML 转为简易 Markdown（保留标题层级） */
  function htmlToMarkdown(html) {
    /* 简单替换：h1-h6 → # 标题 */
    var md = html;
    /* 表格优先转换：docx 表格 → 每行「## 首列 + 表头：值」字段块。
       必须在 <p>/<li> 替换之前执行（单元格内还有原始 <p> 标签），
       否则表格被 stripTags 拼成一坨导致识别失效 */
    md = md.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, function (_, tbl) {
      var rows = [];
      var trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi, trM;
      while ((trM = trRe.exec(tbl))) {
        var cells = [];
        var tdRe = /<(?:td|th)[^>]*>([\s\S]*?)<\/(?:td|th)>/gi, tdM;
        while ((tdM = tdRe.exec(trM[1]))) cells.push(stripTags(tdM[1]).replace(/\s+/g, ' ').trim());
        if (cells.some(function (c) { return c; })) rows.push(cells);
      }
      if (!rows.length) return '';
      var headers = rows[0];
      /* 表头判定：含 <th>，或首行出现 名称/类型/属性 等典型字段词 */
      var hasHeaders = /<th/i.test(tbl) || headers.some(function (h) { return /^(名称|名字|类型|条目|属性|项目|字段|说明|描述)$/.test(h); });
      var out = '\n';
      var dataRows = hasHeaders ? rows.slice(1) : rows;
      dataRows.forEach(function (cells) {
        if (!cells.length || !cells[0]) return;
        out += '## ' + cells[0] + '\n';
        if (hasHeaders) {
          for (var ci = 1; ci < cells.length; ci++) {
            if (!cells[ci]) continue;
            out += (headers[ci] || ('列' + (ci + 1))) + '：' + cells[ci] + '\n';
          }
        } else {
          var body = cells.slice(1).filter(Boolean).join('，');
          if (body) out += body + '\n';
        }
        out += '\n';
      });
      return out;
    });
    /* 图片优先提取：mammoth 会把 docx 内嵌图片转成 <img src="data:...">，
       先摘出来转成 Markdown 图片语法，避免被 stripTags 清掉 */
    var images = [];
    md = md.replace(/<img[^>]*src="(data:image\/[^;"]+;base64,[^"]*)"[^>]*>/gi, function (_, src) {
      images.push(src);
      return '\n@@IMG' + (images.length - 1) + '@@\n';
    });
    md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, function(_, c) { return '# ' + stripTags(c) + '\n\n'; });
    md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, function(_, c) { return '## ' + stripTags(c) + '\n\n'; });
    md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, function(_, c) { return '### ' + stripTags(c) + '\n\n'; });
    md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, function(_, c) { return '#### ' + stripTags(c) + '\n\n'; });
    md = md.replace(/<h5[^>]*>([\s\S]*?)<\/h5>/gi, function(_, c) { return '##### ' + stripTags(c) + '\n\n'; });
    md = md.replace(/<h6[^>]*>([\s\S]*?)<\/h6>/gi, function(_, c) { return '###### ' + stripTags(c) + '\n\n'; });
    /* 段落 */
    md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, function(_, c) { return stripTags(c) + '\n\n'; });
    /* 列表 */
    md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, function(_, c) { return '- ' + stripTags(c).trim() + '\n'; });
    md = md.replace(/<(ul|ol)[^>]*>/gi, '\n');
    md = md.replace(/<\/(ul|ol)>/gi, '\n');
    /* 加粗/斜体 */
    md = md.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**');
    md = md.replace(/<b[^>]*>([\s\S]*?)<\/b>/gi, '**$1**');
    md = md.replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*');
    md = md.replace(/<i[^>]*>([\s\S]*?)<\/i>/gi, '*$1*');
    /* 换行 */
    md = md.replace(/<br\s*\/?>/gi, '\n');
    /* 清除剩余标签 */
    md = stripTags(md);
    /* 图片占位还原为 Markdown 图片语法（限单张 ≤2MB，超出以文字占位提示） */
    md = md.replace(/@@IMG(\d+)@@/g, function (_, i) {
      const src = images[Number(i)];
      if (!src) return '';
      if (src.length > 2 * 1024 * 1024) return '\n[图片过大未导入（' + Math.round(src.length / 1024) + 'KB）]\n';
      return '\n![](' + src + ')\n';
    });
    /* 清除多余空行 */
    md = md.replace(/\n{3,}/g, '\n\n');
    return md.trim();
  }

  function stripTags(s) {
    return String(s || '').replace(/<[^>]+>/g, '');
  }

  /* ---------- 预览弹窗 ---------- */
  function showPreview(items, worldName) {
    return new Promise(function (resolve) {
      var dlg = document.getElementById('wf-dialog');

      var typeOptions = WF.allTypes().map(function (t) {
        return '<option value="' + WF.esc(t.name) + '">' + (t.icon || '') + ' ' + WF.esc(t.name) + '</option>';
      }).join('');

      /* 置信度徽章：按规则评分分档，帮助把核对精力花在弱项上 */
      function confBadge(sc) {
        if (sc >= 6) return '<span class="imp-conf c-hi" title="识别依据充分（评分 ' + sc + '）">●●●</span>';
        if (sc >= 3) return '<span class="imp-conf c-mid" title="识别依据中等（评分 ' + sc + '），建议核对类型">●●○</span>';
        if (sc >= 1) return '<span class="imp-conf c-low" title="识别依据较弱（评分 ' + sc + '），建议核对">●○○</span>';
        return '<span class="imp-conf c-none" title="无评分（AI 结果或手动添加）">—</span>';
      }

      var rows = items.map(function (item, idx) {
        var bodyPreview = WF.esc((item.body || '').slice(0, 80) + ((item.body || '').length > 80 ? '…' : ''));
        var typeSel = typeOptions.replace('value="' + item.type + '"', 'value="' + item.type + '" selected');
        return '<tr class="imp-row' + (item._included ? '' : ' imp-excluded') + '" data-idx="' + idx + '">' +
          '<td class="imp-check"><input type="checkbox"' + (item._included ? ' checked' : '') + ' data-imp-check="' + idx + '"></td>' +
          '<td class="imp-name"><input type="text" value="' + WF.esc(item.name) + '" data-imp-name="' + idx + '"></td>' +
          '<td class="imp-type"><select data-imp-type="' + idx + '">' + typeSel + '</select></td>' +
          '<td class="imp-conf-cell">' + confBadge(item._score || 0) + '</td>' +
          '<td class="imp-body">' + bodyPreview + '</td>' +
          '<td class="imp-tags">' + (item.tags || []).map(function (t) { return '<span class="tag">' + WF.esc(t) + '</span>'; }).join('') + '</td>' +
          '<td class="imp-del"><button class="btn small danger" data-imp-del="' + idx + '">✕</button></td>' +
          '</tr>';
      }).join('');

      var includedCount = items.filter(function (i) { return i._included; }).length;

      dlg.innerHTML =
        '<div class="dlg-form import-preview">' +
        '<h3>📄 导入预览 — ' + WF.esc(worldName) + '</h3>' +
        '<div class="imp-toolbar">' +
        '<label class="imp-sel-all"><input type="checkbox" id="imp-select-all" checked> 全选</label>' +
        '<span class="imp-count">已选 <b id="imp-included-count">' + includedCount + '</b> / ' + items.length + ' 条</span>' +
        '</div>' +
        '<div class="imp-table-wrap"><table class="imp-table">' +
        '<thead><tr><th>✓</th><th>名称</th><th>类型</th><th>置信度</th><th>正文预览</th><th>标签</th><th></th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table></div>' +
        '<div class="dlg-btns">' +
        '<button type="button" class="btn" data-close>取消</button>' +
        '<button type="button" class="btn primary" id="imp-confirm">确认导入（' + includedCount + ' 条）</button>' +
        '</div></div>';

      dlg.showModal();

      var currentItems = items;

      function updateCount() {
        var cnt = currentItems.filter(function (i) { return i._included; }).length;
        var el = document.getElementById('imp-included-count');
        if (el) el.textContent = cnt;
        var btn = document.getElementById('imp-confirm');
        if (btn) btn.textContent = '确认导入（' + cnt + ' 条）';
      }

      dlg.querySelector('#imp-select-all').addEventListener('change', function (e) {
        var checked = e.target.checked;
        currentItems.forEach(function (item) { item._included = checked; });
        dlg.querySelectorAll('[data-imp-check]').forEach(function (cb) { cb.checked = checked; });
        dlg.querySelectorAll('.imp-row').forEach(function (tr) {
          tr.classList.toggle('imp-excluded', !checked);
        });
        updateCount();
      });

      dlg.addEventListener('click', function handler(e) {
        var checkEl = e.target.closest('[data-imp-check]');
        if (checkEl) {
          var idx = Number(checkEl.dataset.impCheck);
          currentItems[idx]._included = checkEl.checked;
          checkEl.closest('.imp-row').classList.toggle('imp-excluded', !checkEl.checked);
          updateCount();
          return;
        }

        var delEl = e.target.closest('[data-imp-del]');
        if (delEl) {
          var idx2 = Number(delEl.dataset.impDel);
          currentItems[idx2]._included = false;
          var row = delEl.closest('.imp-row');
          if (row) row.classList.add('imp-excluded');
          var cb = row && row.querySelector('[data-imp-check]');
          if (cb) cb.checked = false;
          updateCount();
          return;
        }
      });

      dlg.addEventListener('change', function handler(e) {
        var nameEl = e.target.closest('[data-imp-name]');
        if (nameEl) {
          currentItems[Number(nameEl.dataset.impName)].name = nameEl.value;
          return;
        }
        var typeEl = e.target.closest('[data-imp-type]');
        if (typeEl) {
          currentItems[Number(typeEl.dataset.impType)].type = typeEl.value;
          return;
        }
      });

      dlg.querySelector('#imp-confirm').addEventListener('click', function () {
        var result = currentItems.filter(function (item) { return item._included; });
        dlg.close();
        resolve(result.length > 0 ? result : null);
      });

      dlg.querySelectorAll('[data-close]').forEach(function (b) {
        b.addEventListener('click', function () { dlg.close(); resolve(null); });
      });

      dlg.onclose = function () { resolve(null); };
    });
  }

  /* ---------- 批量创建条目 ---------- */
  /* opts.mergeExisting：同名条目不新建，而是把正文/标签/字段合并进已有条目 */
  async function createEntries(items, worldId, opts) {
    opts = opts || {};
    var mergedCount = 0;
    var existingByName = {};
    if (opts.mergeExisting) {
      var all = await WF.db.peekRaw('entries');
      all.forEach(function (e) { if (e.worldId === worldId) existingByName[normName(e.name)] = e; });
    }
    var toMerge = [];
    var entries = [];
    var relJobs = []; /* AI 抽取的实体关系，待条目落库后按名称对齐建边 */
    items.forEach(function (item) {
      /* 兜底：章节标题类名字（编年史/总览/第X章/数字编号…）不创建条目 */
      if (isNonGeoName(item.name)) return;
      relJobs.push({ name: item.name, rels: item.rels || [] });
      if (opts.mergeExisting) {
        var ex = existingByName[normName(item.name)];
        if (ex) {
          /* 合并进已有条目：正文追加不重复段、标签取并集、字段补空 */
          var nb = String(item.body || '').trim();
          if (nb) {
            var gp = String(ex.body || '').trim();
            if (!gp) ex.body = nb;
            else if (gp.indexOf(nb.slice(0, 40)) === -1 && nb.indexOf(gp.slice(0, 40)) === -1
              && gp.length + nb.length + 2 < 8000) {
              ex.body = gp + '\n\n' + nb;
            }
          }
          (item.tags || []).forEach(function (t) { if (ex.tags.indexOf(t) === -1) ex.tags.push(t); });
          Object.keys(item.fields || {}).forEach(function (k) {
            if (!ex.fields[k] && item.fields[k]) ex.fields[k] = item.fields[k];
          });
          ex.updatedAt = Date.now();
          toMerge.push(ex);
          mergedCount++;
          return;
        }
      }
      var t = WF.typeMirror[item.type] || WF.TYPES[item.type] || WF.TYPES['其他'];
      var fields = {};
      var defaultFields = WF.FIELDS[item.type] || [];
      if (!defaultFields.length && WF.typeMirror[item.type] && WF.typeMirror[item.type].tpl) {
        defaultFields = (WF.typeMirror[item.type].tpl.tplFields || []).map(function (f) { return [f.k, f.v || '']; });
      }
      if (!defaultFields.length) defaultFields = WF.FIELDS['其他'] || [];
      defaultFields.forEach(function (f) { fields[f[0]] = f[1]; });
      if (item.fields) {
        for (var k in item.fields) {
          if (item.fields[k]) fields[k] = item.fields[k];
        }
      }
      /* 事件条目缺「日期」字段时，从名称/正文自动提取（如“帝国历727年”“【裂光战争前3年】”），
         保证导入的事件直接正确落入时间线与编年分组 */
      if (item.type === '事件' && !String(fields['日期'] || '').trim() && WF.wiki && WF.wiki.guessEventDate) {
        var gDate = WF.wiki.guessEventDate({ name: item.name, body: item.body || '' });
        if (gDate) fields['日期'] = gDate;
      }
      entries.push({
        id: WF.uid(),
        worldId: worldId,
        name: item.name,
        type: item.type,
        tags: item.tags || [],
        fields: fields,
        cover: WF.makeCover(item.name, t.color, t.icon),
        body: item.body || '',
        favorite: false,
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
    });

    if (entries.length) await WF.db.putMany('entries', entries);
    if (toMerge.length) await WF.db.putMany('entries', toMerge);
    /* 自动建边：把 AI 抽取的实体关系写成 edges（名称对齐到本世界条目，含合并与已存在的），无向去重 */
    var edgeCount = 0;
    if (relJobs.length && relJobs.some(function (j) { return (j.rels || []).length; })) {
      var nameIndex = {};
      (await WF.db.peekRaw('entries')).forEach(function (e) {
        if (e.worldId === worldId && e.name) nameIndex[normName(e.name)] = e.id;
      });
      var edgesToPut = [], edgeSeen = {};
      relJobs.forEach(function (job) {
        var fromId = nameIndex[normName(job.name)];
        if (!fromId) return;
        (job.rels || []).slice(0, 8).forEach(function (r) {
          if (!r || !r.target || !r.label) return;
          var toId = nameIndex[normName(r.target)];
          if (!toId || toId === fromId) return;
          var lo = fromId < toId ? fromId : toId, hi = fromId < toId ? toId : fromId;
          var key = lo + '|' + hi + '|' + r.label;
          if (edgeSeen[key]) return;
          edgeSeen[key] = true;
          edgesToPut.push({ id: WF.uid(), worldId: worldId, fromId: fromId, toId: toId, label: String(r.label).slice(0, 20) });
        });
      });
      if (edgesToPut.length) { await WF.db.putMany('edges', edgesToPut); edgeCount = edgesToPut.length; }
    }
    await WF.app.touchWorld();
    return { created: entries, merged: mergedCount, edges: edgeCount };
  }

  /* ---------- 大文档子线程分析（失败回退主线程） ---------- */
  function analyzeViaWorker(text) {
    return new Promise(function (resolve, reject) {
      var wk = new Worker(WF.workerUrl('js/analyze-worker.js'));
      var timer = setTimeout(function () { try { wk.terminate(); } catch (e) {} reject(new Error('分析超时')); }, 120000);
      wk.onmessage = function (ev) {
        var d = ev.data || {};
        clearTimeout(timer);
        try { wk.terminate(); } catch (e2) {}
        if (d.type === 'done') resolve(d.items); else reject(new Error(d.message || 'Worker 分析失败'));
      };
      wk.onerror = function (e) { clearTimeout(timer); reject(new Error(e.message || 'Worker 加载失败')); };
      wk.postMessage({ text: text, types: Object.keys(WF.typeMirror || {}) });
    });
  }

  /* ---------- 文件选择辅助 ---------- */
  function pickFile() {
    /* 支持多选：一次挑多个文档合并为一个文本流分析 */
    return new Promise(function (resolve) {
      var input = document.createElement('input');
      input.type = 'file';
      /* Android WebView 系统文件选择器只认 MIME 类型，纯扩展名 accept 会导致"无可选文件"；
         移动端不限制类型，选择后按扩展名校验（不支持的格式已有明确报错） */
      var IS_ANDROID = /Android/i.test(navigator.userAgent) || !!window.Capacitor;
      if (!IS_ANDROID) input.accept = '.docx,.txt,.md';
      input.multiple = true;
      /* display:none 会让部分 Android WebView 不弹出选择器，改用屏幕外定位 */
      input.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;width:1px;height:1px';
      document.body.appendChild(input);
      var done = false;
      input.onchange = function () {
        done = true;
        var files = input.files ? Array.prototype.slice.call(input.files) : [];
        input.remove();
        resolve(files.length ? files : null);
      };
      /* 处理用户取消选择的情况 */
      window.addEventListener('focus', function onFocus() {
        setTimeout(function () {
          if (!done) {
            done = true;
            input.remove();
            resolve(null);
            window.removeEventListener('focus', onFocus);
          }
        }, 300);
      });
      input.click();
    });
  }

  /* ---------- 主流程：导入文档 ---------- */
  async function startImport() {
    /* 第一步：选择文件（可多选，合并为一个文本流分析） */
    var files = await pickFile();
    if (!files) return;
    var file = files[0];

    /* 第二步：选择分析方式和目标 */
    var worldId = WF.app.worldId;
    var worldName = '';
    if (worldId) {
      var w = await WF.db.get('worlds', worldId);
      worldName = w ? w.name : '';
    }

    var cfg = await getModelConfig();
    var IS_MOBILE_DEV = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    var modelOpts = AI_MODELS.map(function (m) {
      return { value: m.id, label: m.label + (m.size > 0 ? ' （约' + m.size + 'MB）' : '') + (IS_MOBILE_DEV && m.id !== 'none' ? ' ⚠️手机易闪退' : '') };
    });
    var methodOpts = [
      { value: 'none', label: '仅规则分析（无需下载）' },
      { value: 'cloud', label: '☁️ 云端 API 分析（快速 · 需配置地址与 Key）' }
    ];
    if (!IS_MOBILE_DEV) methodOpts = methodOpts.concat(modelOpts); /* 本地模型仅桌面（手机内存易闪退） */

    var res = await WF.openFormModal({
      title: '📥 导入文档 — ' + file.name,
      fields: [
        { name: 'target', label: '导入目标', type: 'select', value: (!worldId || /^示例/.test(worldName || '')) ? 'new' : 'current', options: [
          { value: 'current', label: worldId ? ('当前世界：' + worldName + (/^示例/.test(worldName || '') ? '（⚠️ 这是示例世界，建议新建）' : '')) : '（无当前世界）' },
          { value: 'new', label: '新建世界' }
        ]},
        { name: 'method', label: '分析方式', type: 'select', value: IS_MOBILE_DEV ? 'none' : (cfg.modelId || DEFAULT_MODEL), options: methodOpts },
        { name: 'webgpu', label: '⚡ WebGPU 加速（实验性 · 部分显卡可能崩溃，崩溃后自动改用 CPU 重试）', type: 'checkbox', value: !!cfg.webgpu },
        { name: 'skipExisting', label: '跳过与世界中已有条目同名的项', type: 'checkbox', value: true },
        { name: 'mergeExisting', label: '或与已有同名条目合并（正文/标签追加到原条目，优先于跳过）', type: 'checkbox', value: false }
      ],
      submitText: '开始分析'
    });
    if (!res) return;
    /* WebGPU 偏好持久化（本地模型推理加速开关） */
    try { var cfgNow = await getModelConfig(); cfgNow.webgpu = !!res.webgpu; await setModelConfig(cfgNow); } catch (e) { /* ignore */ }
    if (res.method !== 'none' && res.method !== 'cloud' && !res.webgpu && window.navigator && !navigator.gpu) {
      WF.toast('当前浏览器不支持 WebGPU，本地模型将使用 CPU 模式（较慢）；也可以改用云端 API 分析', 'warn');
    }

    /* 如果选新建世界，先创建 */
    if (res.target === 'new' || !worldId) {
      var nameRes = await WF.openFormModal({
        title: '新建世界',
        fields: [
          { name: 'name', label: '世界名称', required: true, placeholder: '例如：艾瑟兰大陆' },
          { name: 'desc', label: '简介（可选）', type: 'textarea', rows: 2 }
        ]
      });
      if (!nameRes) return;
      var newWorld = {
        id: WF.uid(), name: nameRes.name, desc: nameRes.desc || '',
        createdAt: Date.now(), updatedAt: Date.now()
      };
      await WF.db.put('worlds', newWorld);
      worldId = newWorld.id;
      worldName = newWorld.name;
      /* 更新侧边栏 */
      var sel = document.getElementById('world-select');
      if (sel) {
        var opt = document.createElement('option');
        opt.value = worldId;
        opt.textContent = worldName;
        opt.selected = true;
        sel.appendChild(opt);
      }
      await WF.db.metaSet('lastWorld', worldId);
    }

    /* 第三步：读取文件内容（多文件时合并为一个文本流，按分隔线衔接） */
    WF.progress.show(files.length > 1 ? '正在读取 ' + files.length + ' 个文件…' : '正在读取文件…');
    var text;
    try {
      if (files.length === 1) {
        text = await readFileContent(file);
      } else {
        var parts = [];
        for (var fi = 0; fi < files.length; fi++) {
          WF.progress.show('正在读取 ' + (fi + 1) + '/' + files.length + '：' + files[fi].name);
          var t = await readFileContent(files[fi]);
          if (t && t.trim()) parts.push('──── 文件：' + files[fi].name + ' ────\n\n' + t.trim());
        }
        text = parts.join('\n\n');
        if (!text) { WF.progress.hide(); WF.toast('所有文件内容均为空', 'warn'); return; }
      }
    } catch (err) {
      WF.progress.hide();
      WF.toast(err.message || '文件读取失败', 'warn');
      return;
    }
    WF.progress.hide();

    if (!text.trim()) {
      WF.toast('文件内容为空', 'warn');
      return;
    }

    /* 第四步：分析 */
    var items = null;
    var method = res.method;

    if (method && method !== 'none') {
      /* AI 分析 */
      try {
        var progressCb = function (msg) { WF.progress.show(msg, { cancel: method === 'cloud' ? cloudCancel : aiCancel }); };
        items = method === 'cloud' ? await cloudAnalyze(text, progressCb) : await aiAnalyze(text, method, progressCb);
      } catch (err) {
        console.error('AI 分析失败:', err);
        if (/已取消/.test(err.message)) {
          WF.progress.hide();
          WF.toast(method === 'cloud' ? '已取消云端分析' : '已取消 AI 分析', 'warn');
          if (method === 'cloud') return;
          items = null;
        } else {
          WF.toast((method === 'cloud' ? '云端 API 分析失败：' : 'AI 分析失败：') + ((err && err.message) || '未知错误') + (method === 'cloud' ? '' : '，已回退到规则分析'), 'warn');
          if (method === 'cloud') return;
          items = null;
        }
      } finally {
        WF.progress.hide(1200);
      }
    }

    /* 规则分析（作为回退或默认） */
    if (!items || items.length === 0) {
      if (text.length > 80000 && typeof Worker !== 'undefined') {
        WF.progress.show('子线程规则分析中…（' + Math.round(text.length / 1024) + ' KB）');
        try {
          items = await analyzeViaWorker(text);
        } catch (eWorker) {
          console.warn('Worker 分析失败，回退主线程:', eWorker.message);
          WF.progress.show('使用规则分析识别中…');
          items = ruleAnalyze(text);
        }
        WF.progress.hide();
      } else {
        WF.progress.show('使用规则分析识别中…');
        items = ruleAnalyze(text);
        WF.progress.hide();
      }
    }

    if (!items || items.length === 0) {
      WF.toast('未能识别出任何条目', 'warn');
      return;
    }

    WF.toast('识别出 ' + items.length + ' 个条目，请预览确认', 'ok');

    /* 第五步：预览 */
    var confirmed = await showPreview(items, worldName);
    if (!confirmed || confirmed.length === 0) {
      WF.toast('已取消导入');
      return;
    }

    /* 第五点五步：同名处理——合并模式优先；否则按选项跳过已有同名条目 */
    if (res.mergeExisting && worldId) {
      /* 合并模式：同名项保留，交给 createEntries 合并进已有条目 */
    } else if (res.skipExisting && worldId) {
      var existingNames = {};
      (await WF.db.peekRaw('entries')).forEach(function (e) {
        if (e.worldId === worldId) existingNames[normName(e.name)] = true;
      });
      var before = confirmed.length;
      confirmed = confirmed.filter(function (i) { return !existingNames[normName(i.name)]; });
      var skipped = before - confirmed.length;
      if (skipped > 0) WF.toast('已跳过 ' + skipped + ' 个与现有条目同名的项');
      if (confirmed.length === 0) { WF.toast('所有条目都已存在，无需导入', 'warn'); return; }
    }

    /* 第六步：批量创建（同名可合并进已有条目） */
    var out = await createEntries(confirmed, worldId, { mergeExisting: !!res.mergeExisting });
    var created = out.created;
    if (out.merged > 0) WF.toast('已将 ' + out.merged + ' 项合并进同名已有条目', 'ok');
    WF.toast('已导入 ' + created.length + ' 个条目！', 'ok');

    /* 第七步：识别出地点时，由地图编辑器预览方位后确认生成。 */
    var locEntries = created.filter(function (e) { return e.type === '地点'; });
    if (locEntries.length && WF.autoMapImage) {
      var goMap = await WF.actionDialog('🗺️ 自动绘制地图',
        '<p>本次导入并创建了 <b>' + locEntries.length + '</b> 个「地点」条目。</p>' +
        '<p>继续后会先识别位置字段、名称和正文中的方位，供你逐项确认；确认后再生成地图。</p>',
        [{ label: '暂不需要', value: null, kind: 'ghost' }, { label: '🗺️ 检查地点并绘图', value: true, kind: 'primary' }]);
      if (goMap) {
        WF.app.show('map');
        if (WF.actions['map-auto-import']) await WF.actions['map-auto-import'](locEntries, worldId);
        return;
      }
    }

    /* 切换到条目图鉴查看结果 */
    WF.wiki.render();
    WF.app.show('wiki');
  }

  /* ---------- 注册全局动作 ---------- */
  WF.action('import-doc', function () {
    startImport();
  });

  /* 粘贴文本导入 */
  WF.action('import-paste', async function () {
    const wid = WF.app.worldId;
    if (!wid) { WF.toast('请先选择或创建一个世界', 'warn'); return; }
    var pasteCfg = await getModelConfig();
    var IS_MOBILE_PASTE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
    var pasteModelOpts = AI_MODELS.map(function (m) {
      return { value: m.id, label: m.label + (m.size > 0 ? ' （约' + m.size + 'MB）' : '') + (IS_MOBILE_PASTE && m.id !== 'none' ? ' ⚠️手机易闪退' : '') };
    });
    const res = await WF.openFormModal({
      title: '📋 粘贴文本导入',
      fields: [
        { name: 'text', label: '粘贴世界观文本（Markdown 或纯文本）', type: 'textarea', rows: 14, required: true,
          placeholder: '支持 Markdown 格式，用 ## 标题分隔不同条目。\n\n例如：\n## 角色名\n种族：人类 职业：法师\n描述文字…' },
        { name: 'method', label: '分析方式', type: 'select', value: IS_MOBILE_PASTE ? 'none' : (pasteCfg.modelId || DEFAULT_MODEL), options: [
          { value: 'none', label: '仅规则分析（无需下载）' },
          { value: 'cloud', label: '☁️ 云端 API 分析（快速 · 需配置地址与 Key）' }
        ].concat(IS_MOBILE_PASTE ? [] : pasteModelOpts)},
        { name: 'webgpu', label: '⚡ WebGPU 加速（实验性 · 部分显卡可能崩溃，崩溃后自动改用 CPU 重试）', type: 'checkbox', value: !!pasteCfg.webgpu },
        { name: 'mergeExisting', label: '与已有同名条目合并（正文/标签追加到原条目）', type: 'checkbox', value: false }
      ],
      submitText: '开始分析'
    });
    if (!res || !res.text || !res.text.trim()) return;
    try { pasteCfg.webgpu = !!res.webgpu; await setModelConfig(pasteCfg); } catch (e) { /* ignore */ }

    WF.progress.show('正在分析粘贴的文本…');
    var items;
    if (res.method === 'cloud') {
      try { items = await WF.fileimport.cloudAnalyze(res.text, function (msg) { WF.progress.show(msg, { cancel: WF.fileimport.cloudCancel }); }); } catch(e) { items = null; if (!/已取消|尚未配置/.test(e.message||'')) WF.toast('云端分析失败：' + (e.message||''), 'warn'); }
    } else if (res.method !== 'none') {
      try { items = await WF.fileimport.aiAnalyze(res.text, res.method, function (msg) { WF.progress.show(msg, { cancel: WF.fileimport.aiCancel }); }); } catch(e) { items = null; }
    }
    if (!items || items.length === 0) {
      if (res.method === 'cloud') { WF.progress.hide(); return; }
      items = WF.fileimport.ruleAnalyze(res.text);
    }
    WF.progress.hide();
    if (!items || items.length === 0) { WF.toast('未能识别出条目', 'warn'); return; }

    WF.toast('识别出 ' + items.length + ' 个条目，请预览确认', 'ok');
    const confirmed = await new Promise(function (resolve) {
      /* 复用 showPreview */
      WF.fileimport._showPreviewInternal(items, res.text.slice(0, 30), resolve);
    });
    if (!confirmed || !confirmed.length) return;
    /* 同名处理：合并模式交给 createEntries；否则跳过已有同名 */
    if (!res.mergeExisting) {
      const existing = {};
      (await WF.db.peekRaw('entries')).forEach(function (e) { if (e.worldId === wid) existing[normName(e.name)] = true; });
      const filtered = confirmed.filter(function (i) { return !existing[normName(i.name)]; });
      if (!filtered.length) { WF.toast('所有条目都已存在', 'warn'); return; }
      confirmed.splice(0, confirmed.length);
      filtered.forEach(function (i) { confirmed.push(i); });
    }
    const out = await createEntries(confirmed, wid, { mergeExisting: !!res.mergeExisting });
    if (out.merged > 0) WF.toast('已将 ' + out.merged + ' 项合并进同名已有条目', 'ok');
    const created = out.created;
    await WF.app.touchWorld();
    WF.toast('已导入 ' + created.length + ' 个条目！', 'ok');
    WF.wiki.render();
  });

  /* ---------- 清除 AI 模型缓存 ---------- */
  async function clearModelCache() {
    _aiPipeline = null;
    var cfg = await getModelConfig();
    cfg.downloaded = false;
    await setModelConfig(cfg);
    if ('caches' in window) {
      try {
        var keys = await caches.keys();
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].indexOf('transformers') !== -1 ||
              keys[i].indexOf('huggingface') !== -1 ||
              keys[i].indexOf('onnx-community') !== -1) {
            await caches.delete(keys[i]);
          }
        }
      } catch (e) { /* ignore */ }
    }
    WF.toast('AI 模型缓存已清除', 'ok');
  }

  /* ---------- 对外暴露 ---------- */
  function _showPreviewInternal(items, worldName, resolve) {
    showPreview(items, worldName).then(resolve);
  }

  return {
    startImport: startImport,
    ruleAnalyze: ruleAnalyze,
    aiAnalyze: aiAnalyze,
    aiMapPlan: aiMapPlan,
    aiCancel: aiCancel,
    cloudAnalyze: cloudAnalyze,
    cloudCancel: cloudCancel,
    cloudRequest: cloudRequest,
    cloudTestConfig: cloudTestConfig,
    loadAIModel: loadAIModel,
    clearModelCache: clearModelCache,
    getModelConfig: getModelConfig,
    setModelConfig: setModelConfig,
    mergeItems: mergeItems,
    _createEntries: createEntries,
    AI_MODELS: AI_MODELS
  };

})();
