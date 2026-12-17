/* ============ 世界锻造 · 问世界（AI 世界观问答，对标 NotebookLM 的资料对话） ============ */
WF.askworld = (function () {

  function wid() { return WF.app.worldId; }
  const HISTORY_LIMIT = 20;
  const sessions = new Map(); /* 按世界保存会话与在途请求，切世界不共用状态 */
  let viewWorldId = null;
  let renderVersion = 0;

  function session(worldId) {
    if (!sessions.has(worldId)) sessions.set(worldId, {
      worldId: worldId, history: [], loaded: false, loading: null,
      generation: 0, request: null, busy: false, pendingQ: '', saving: Promise.resolve()
    });
    return sessions.get(worldId);
  }

  function cleanHistory(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(function (h) {
      return h && typeof h.q === 'string' && typeof h.a === 'string';
    }).slice(-HISTORY_LIMIT).map(function (h) {
      return { q: h.q, a: h.a, src: (Array.isArray(h.src) ? h.src : []).filter(function (s) {
        return s && typeof s.id === 'string' && typeof s.name === 'string';
      }).slice(0, 6).map(function (s) {
        return { id: s.id, name: s.name, type: typeof s.type === 'string' ? s.type : '其他' };
      }) };
    });
  }

  async function loadHistory(s) {
    if (s.loaded) return;
    if (s.loading) return s.loading;
    const generation = s.generation;
    s.loading = (async function () {
      try {
        const rows = await WF.db.metaGet('askHistory_' + s.worldId);
        if (s.generation !== generation) return;
        s.history = cleanHistory(rows);
        s.loaded = true;
      } catch (eLoad) {
        if (s.generation === generation) throw eLoad;
      } finally { s.loading = null; }
    })();
    return s.loading;
  }

  /* 同一世界串行写入快照，避免较慢的旧保存覆盖清空或新回答。 */
  async function saveHistory(s) {
    const rows = cleanHistory(s.history);
    const saved = s.saving.then(function () { return WF.db.metaSet('askHistory_' + s.worldId, rows); });
    s.saving = saved.catch(function () { /* 后续保存仍可重试 */ });
    try { await saved; return true; }
    catch (eSave) {
      if (wid() === s.worldId) WF.toast('对话保存失败，刷新可能丢失，请重试：' + (eSave.message || '未知错误'), 'warn');
      return false;
    }
  }

  function currentRequest(s, request) {
    return s.request === request && s.generation === request.generation;
  }

  const SUGGESTIONS = [
    '这个世界的核心冲突是什么？',
    '有哪些重要势力？各自立场如何？',
    '主要角色有谁？之间是什么关系？',
    '按时间顺序列出重大事件',
    '有哪些重要地点？分别在哪里？'
  ];

  async function render() {
    const v = document.getElementById('view-ask');
    if (!v) return;
    const worldId = wid();
    const version = ++renderVersion;
    viewWorldId = worldId;
    if (!worldId) { v.innerHTML = WF.app.noWorldHtml(); return; }
    const s = session(worldId);
    v.innerHTML =
      '<div class="view-head"><div><h1><span class="he-e">💬 </span>问世界</h1>' +
      '<div class="sub">AI 编年史官只依据你世界里的资料回答，资料没记载会直说；回答里的 [[条目名]] 可点击直达</div></div>' +
      '<div class="head-actions"><button class="btn" data-action="ask-clear">🧹 清空对话</button></div></div>' +
      '<div class="ask-wrap"><div class="ask-log" id="ask-log"></div>' +
      '<div class="ask-sugs" id="ask-sugs"></div>' +
      '<div class="ask-inputrow"><textarea id="ask-input" rows="2" placeholder="问点什么…例如：这个世界的核心冲突是什么？（Enter 发送）"></textarea>' +
      '<button class="btn primary" data-action="ask-send" id="ask-send">发送</button></div></div>';
    renderLog(s);
    renderSugs();
    bindInput();
    try { await loadHistory(s); }
    catch (eLoad) {
      if (version === renderVersion && wid() === worldId) WF.toast('读取对话失败，请重试：' + (eLoad.message || '未知错误'), 'warn');
    }
    if (version === renderVersion) renderLog(s);
  }

  function renderSugs() {
    const box = document.getElementById('ask-sugs');
    if (!box) return;
    box.innerHTML = SUGGESTIONS.map(function (s) {
      return '<button class="chip" data-action="ask-sug" data-q="' + WF.esc(s) + '">' + WF.esc(s) + '</button>';
    }).join('');
  }

  function renderLog(s) {
    if (wid() !== s.worldId || viewWorldId !== s.worldId) return;
    const log = document.getElementById('ask-log');
    if (!log) return;
    const send = document.getElementById('ask-send');
    if (send) send.disabled = s.busy;
    log.innerHTML = s.history.map(function (h) {
      const src = (h.src || []).length
        ? '<div class="ask-src">📎 依据：' + h.src.map(function (s) {
            const ev = s.type === '事件';
            return '<a data-action="wiki-rel-open" data-id="' + WF.esc(s.id) + '" title="点击打开条目核对"><span data-wf-skip>' + WF.esc(s.name) + '</span></a>';
          }).join('　') +
          (h.src.some(function (s) { return s.type === '事件'; })
            ? '　<a class="ask-tl" data-action="ask-goto-tl" title="在时间线中查看这些事件">⏳ 查看时间线</a>'
            : '') + '</div>'
        : '';
      return '<div class="ask-q" data-wf-skip>🙋 ' + WF.esc(h.q) + '</div><div class="ask-a prose" data-wf-skip>' + WF.md(h.a) + '</div>' + src;
    }).join('') + (s.busy ? '<div class="ask-q" data-wf-skip>🙋 ' + WF.esc(s.pendingQ) + '</div><div class="ask-a prose ask-loading">' + WF.esc(WF.t('📜 编年史官正在翻阅你的世界资料…')) + '</div>' : '');
    log.scrollTop = log.scrollHeight;
  }

  function bindInput() {
    const ta = document.getElementById('ask-input');
    if (!ta) return;
    ta.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); WF.actions['ask-send'](); }
    });
    setTimeout(function () { ta.focus(); }, 60);
  }

  /* 中文 2-gram + 英数分词 */
  function tokenize(q) {
    const s = String(q).toLowerCase().replace(/[，。？！、：“”‘’（）()\s]+/g, ' ').trim();
    const words = [];
    s.split(/\s+/).forEach(function (w) {
      if (!w) return;
      if (/^[\u4e00-\u9fa5]+$/.test(w) && w.length > 2) {
        for (let i = 0; i < w.length - 1; i++) words.push(w.slice(i, i + 2));
        words.push(w);
      } else words.push(w);
    });
    return words.filter(function (t) { return t.length >= 2; });
  }

  /* 检索：按问题关键词为条目打分，取最相关的 6 条作上下文 */
  function pickEntries(entries, q) {
    const toks = tokenize(q);
    const scored = entries.map(function (e) {
      const nameL = String(e.name || '').toLowerCase();
      const fieldsText = Object.keys(e.fields || {}).map(function (k) { return e.fields[k]; }).join(' ').toLowerCase();
      const bodyL = String(e.body || '').toLowerCase();
      let score = 0;
      toks.forEach(function (t) {
        if (nameL.indexOf(t) !== -1) score += 6;
        if (fieldsText.indexOf(t) !== -1) score += 3;
        const idx = bodyL.indexOf(t);
        if (idx !== -1) score += 1 + Math.max(0, 3 - Math.floor(idx / 400));
      });
      return { e: e, score: score };
    }).filter(function (x) { return x.score > 0; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, 6);
    if (!scored.length) return entries.slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; }).slice(0, 4);
    return scored.map(function (x) { return x.e; });
  }

  /* 上下文构建（供沉浸写作 AI 等 Story Bible 联动复用） */
  function pickContext(q, entries, capChars) {
    const picked = pickEntries(entries || [], q || '');
    let budget = 0;
    const blocks = picked.map(function (e) {
      /* 英文界面：字段名与内置类型名在给模型的资料里也用英文 */
      const en = WF.lang !== 'zh';
      const fields = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] || '').trim(); }).slice(0, 6)
        .map(function (k) { return (en ? WF.t(k) + ': ' : k + '：') + String(e.fields[k]).slice(0, 80); }).join(en ? '; ' : '；');
      const per = budget > 4500 ? 300 : 900;
      const body = String(e.body || '').replace(/\s+/g, ' ').slice(0, per);
      budget += body.length;
      if (en) return '[' + e.name + ' (' + WF.t(e.type || '其他') + (fields ? '; ' + fields : '') + ')] ' + body;
      return '【' + e.name + '（' + (e.type || '其他') + (fields ? '；' + fields : '') + '）】' + body;
    });
    let ctx = blocks.join('\n\n');
    if (capChars && ctx.length > capChars) ctx = ctx.slice(0, capChars);
    return ctx;
  }

  async function ask(q) {
    const worldId = wid();
    if (!worldId || !q) return;
    const s = session(worldId);
    if (s.busy) return;
    const request = { generation: s.generation };
    s.request = request;
    s.busy = true; s.pendingQ = q; renderLog(s);
    let row = null;
    try {
      await loadHistory(s);
      if (!currentRequest(s, request)) return;
      const cfg = await WF.db.metaGet('cloudApiConfig');
      if (!currentRequest(s, request)) return;
      if (!cfg || !cfg.baseUrl || !cfg.apiKey) {
        if (wid() === worldId) WF.toast('请先在设置里配置云端 API（⚙️ 设置 → ☁️ 云端 API 分析）', 'warn');
        return;
      }
      const entries = (await WF.db.peekRaw('entries')).filter(function (e) { return e.worldId === worldId; });
      if (!currentRequest(s, request)) return;
      if (!entries.length) {
        if (wid() === worldId) WF.toast('当前世界还没有条目，先导入或创建一些资料', 'warn');
        return;
      }
      const picked = pickEntries(entries, q);
      let budget = 0;
      const context = picked.map(function (e) {
        const fields = Object.keys(e.fields || {}).filter(function (k) { return String(e.fields[k] || '').trim(); }).slice(0, 6)
          .map(function (k) { return k + '：' + String(e.fields[k]).slice(0, 80); }).join('；');
        const per = budget > 6000 ? 300 : 1200;
        const body = String(e.body || '').replace(/\s+/g, ' ').slice(0, per);
        budget += body.length;
        return '【' + e.name + '（' + (e.type || '其他') + (fields ? '；' + fields : '') + '）】\n' + body;
      }).join('\n\n');
      const histText = s.history.slice(-2).map(function (h) {
        return '问：' + h.q + '\n答：' + String(h.a).slice(0, 400);
      }).join('\n');
      /* 英文界面：用英文提问，编年史官用英文回答 */
      const PR = WF.lang === 'zh' ? null : {
        sys: 'You are the chronicler of a fictional world. Answer only from [WORLD MATERIAL]. If the material does not contain the answer, say plainly "The material has no record of this". Never invent anything. Answer briefly in English. Write entry names as [[entry name]] so they become links.',
        user: function (hist, context, q) {
          return (hist ? '[EARLIER CONVERSATION]\n' + hist + '\n\n' : '') + '[WORLD MATERIAL]\n' + context + '\n\n[QUESTION]\n' + q;
        }
      };
      const t0 = Date.now();
      const data = await WF.fileimport.cloudRequest(cfg, [
        { role: 'system', content: PR ? PR.sys : '你是一个虚构世界的编年史官。只依据【世界资料】回答问题；资料中没有的信息明确回答“资料中没有记载”，严禁编造。用简洁的中文回答，涉及条目名时用 [[条目名]] 双链格式。' },
        { role: 'user', content: PR ? PR.user(histText, context, q) : ((histText ? '【此前对话】\n' + histText + '\n\n' : '') + '【世界资料】\n' + context + '\n\n【问题】\n' + q) }
      ], function (m) {
        if (!currentRequest(s, request) || wid() !== worldId || viewWorldId !== worldId) return;
        const load = document.querySelector('.ask-loading');
        if (load) load.textContent = WF.t('📜 {0}（{1} 秒）', m || WF.t('思考中…'), Math.round((Date.now() - t0) / 1000));
      }, 120000, 1200);
      if (!currentRequest(s, request)) return;
      let c = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
      if (Array.isArray(c)) c = c.map(function (p) { return p.text || ''; }).join('');
      const answer = typeof c === 'string' ? c.trim().replace(/^```(?:markdown|md)?\s*\n?/i, '').replace(/\n?```\s*$/, '') : '';
      if (!answer) row = { q: q, a: '_AI 没有返回内容，请重试。_' };
      else row = { q: q, a: answer, src: picked.map(function (e) { return { id: e.id, name: e.name, type: e.type || '其他' }; }) };
    } catch (eAsk) {
      if (currentRequest(s, request)) {
        if (wid() === worldId) WF.progress.hide(300);
        if (s.loaded) row = { q: q, a: '_提问失败：' + (eAsk.message || '未知错误') + '_' };
        else if (wid() === worldId) WF.toast('读取对话失败，请重试：' + (eAsk.message || '未知错误'), 'warn');
      }
    } finally {
      if (currentRequest(s, request)) {
        if (row) {
          s.history.push(row);
          s.history = cleanHistory(s.history);
          await saveHistory(s);
        }
        if (currentRequest(s, request)) {
          s.request = null;
          s.busy = false; s.pendingQ = '';
          renderLog(s);
        }
      }
    }
  }

  WF.action('ask-send', function () {
    if (!wid() || session(wid()).busy) return;
    const ta = document.getElementById('ask-input');
    if (!ta) return;
    const q = ta.value.trim();
    if (!q) { WF.toast('先输入问题', 'warn'); return; }
    ta.value = '';
    return ask(q);
  });
  WF.action('ask-sug', function (el) { return ask(el.dataset.q); });
  /* 问世界 → 时间线联动：回答涉及事件时一键跳转 */
  WF.action('ask-goto-tl', function () { WF.app.show('timeline'); });
  WF.action('ask-clear', async function () {
    const worldId = wid();
    if (!worldId) return;
    const s = session(worldId);
    ++s.generation; s.request = null;
    s.busy = false; s.pendingQ = '';
    s.history = []; s.loaded = true;
    renderLog(s);
    if (await saveHistory(s)) {
      if (wid() === worldId) WF.toast('对话已清空', 'ok');
    }
  });

  return {
    render: render,
    pickContext: pickContext
  };
})();
