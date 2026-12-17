/* ============ 世界锻造 · 工具函数 ============ */
window.WF = window.WF || {};

/* 界面语言：i18n.js 载入后接管；未载入时原样返回中文 */
WF.lang = WF.lang || 'zh';
WF.t = WF.t || function (s) {
  var args = Array.prototype.slice.call(arguments, 1);
  return String(s).replace(/\{(\d+)\}/g, function (whole, i) {
    var v = args[Number(i)];
    return v == null ? '' : String(v);
  });
};
WF.locale = WF.locale || function () { return WF.lang === 'en' ? 'en-US' : 'zh-CN'; };

/* Worker 跟随页面脚本版本；依赖脚本继续传递同一版本。 */
WF.assetVersion = (function () {
  const script = document.currentScript;
  return script && script.src ? new URL(script.src, location.href).searchParams.get('v') || '1.0.1' : '1.0.1';
})();
WF.workerUrl = function (path) {
  return path + (path.indexOf('?') === -1 ? '?' : '&') + 'v=' + encodeURIComponent(WF.assetVersion);
};

WF.uid = function () {
  return (crypto.randomUUID ? crypto.randomUUID()
    : 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
};

WF.esc = function (s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
};

WF.debounce = function (fn, ms) {
  let t = null;
  return function () {
    const a = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(function () { fn.apply(self, a); }, ms);
  };
};

/* 常驻进度条：下载/加载等连续进度只更新这一条，不弹新窗 */
WF.progress = (function () {
  let el = null, hideTimer = null, owner = null, serial = 0;
  function node() {
    if (el && document.body.contains(el)) return el;
    el = document.createElement('div');
    el.className = 'wf-progress';
    el.innerHTML = '<span class="wf-progress-spin"></span><span class="wf-progress-text"></span><button class="wf-progress-cancel" title="取消">✕</button>';
    document.body.appendChild(el);
    return el;
  }
  const api = {
    /* Legacy show/hide remain valid; they cannot overwrite an owned task. */
    show: function (msg, opts) {
      if (owner && (!opts || opts.task !== owner)) return;
      clearTimeout(hideTimer);
      const n = node();
      n.querySelector('.wf-progress-text').textContent = msg;
      n.setAttribute('role', 'status');
      const btn = n.querySelector('.wf-progress-cancel');
      btn.title = WF.t('取消');
      btn.setAttribute('aria-label', WF.t('取消'));
      if (opts && opts.cancel) {
        btn.style.display = '';
        btn.onclick = function () { opts.cancel(); };
      } else {
        btn.style.display = 'none';
        btn.onclick = null;
      }
      n.classList.add('show');
    },
    hide: function (delay) {
      if (owner) return;
      clearTimeout(hideTimer);
      const generation = serial;
      hideTimer = setTimeout(function () { if (!owner && serial === generation && el) el.classList.remove('show'); }, delay == null ? 600 : delay);
    },
    /* Stage percentages describe work checkpoints, NOT a time estimate. */
    begin: function (stage, opts) {
      opts = opts || {};
      if (owner) owner.cancel();
      const started = Date.now(), id = ++serial;
      let timer = null, ended = false, percent = null;
      const task = {
        id: id, cancelled: false,
        update: function (next, value) {
          if (ended || owner !== task) return false;
          if (next != null) stage = next;
          percent = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : null;
          paint(); return true;
        },
        finish: function () {
          if (ended) return;
          ended = true; clearInterval(timer);
          if (owner !== task) return;
          owner = null; api.hide(0);
        },
        cancel: function () {
          if (ended) return;
          task.cancelled = true;
          task.finish();
          if (opts.cancel) opts.cancel();
        }
      };
      function paint() {
        if (owner !== task || ended) return;
        const seconds = Math.floor((Date.now() - started) / 1000);
        const elapsed = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
        api.show(WF.t(stage) + (percent == null ? '' : ' · ' + percent + '%') + ' · ' + WF.t('已用时 {0}', elapsed) + ' · ' + WF.t('剩余时间暂无法估计'), { task: task, cancel: opts.cancel ? task.cancel : null });
      }
      owner = task; paint(); timer = setInterval(paint, 1000);
      return task;
    },
    update: function (task, stage, percent) { return task && task.update(stage, percent); },
    finish: function (task) { if (task) task.finish(); },
    cancel: function (task) { if (task) task.cancel(); }
  };
  return api;
})();

/* 地图显示副本：交互视图用 ≤3200px 的降采样版（缩放/平移不栅格化巨型图层，杜绝卡顿），
   原图仅存于 IndexedDB 与导出。按地图 id 缓存。 */
WF.mapDisplay = (function () {
  const cache = new Map();
  return function (map, cb) {
    const src = map.image || '';
    if (!src) { cb('', 0, 0); return; }
    const hit = cache.get(map.id);
    if (hit) { cb(hit.url, hit.w, hit.h); return; }
    const probe = new Image();
    probe.onload = function () {
      try {
        const maxW = 3200;
        if (probe.width <= maxW) {
          cache.set(map.id, { url: src, w: probe.width, h: probe.height });
          cb(src, probe.width, probe.height);
          return;
        }
        const k = maxW / probe.width;
        const c2 = document.createElement('canvas');
        c2.width = maxW;
        c2.height = Math.round(probe.height * k);
        c2.getContext('2d').drawImage(probe, 0, 0, c2.width, c2.height);
        const url = c2.toDataURL('image/jpeg', 0.82);
        /* LRU 上限：显示副本最多缓存 8 张，防多图内存增长 */
        if (cache.size > 4) {
          const first = cache.keys().next().value;
          cache.delete(first);
        }
        cache.set(map.id, { url: url, w: c2.width, h: c2.height });
        cb(url, c2.width, c2.height);
      } catch (e) { cb(src, 0, 0); }
    };
    probe.onerror = function () { cb(src, 0, 0); };
    probe.src = src;
  };
})();

/* 大封面拆分：内联封面超过阈值时移入 entryCovers 独立存储，
   条目记录只留 KB 级缩略图——条目图鉴/图谱/时间线的批量加载不再解析大图。
   返回 { entry: 改写后的条目, coverRec: 需写入 entryCovers 的记录 } */
WF.splitCover = async function (entry) {
  const out = { entry: entry, coverRec: null };
  try {
    if (!entry.cover || entry.cover.length <= 60000) return out; /* 小封面（默认封面/已压缩）保持内联 */
    const full = entry.cover;
    const thumb = await new Promise(function (res) { WF.thumb(full, 480, res); });
    if (thumb && thumb !== full && thumb.length < full.length) {
      out.coverRec = { id: entry.id, image: full };
      entry.cover = '';
      entry.coverThumb = thumb;
    }
  } catch (e) { /* 拆分失败保持原样 */ }
  return out;
};
/* 详情页封面取用：优先内联，其次独立存储（异步，仅详情/导出场景少量调用） */
WF.entryCoverFull = async function (entry) {
  if (entry.cover) return entry.cover;
  const rec = await WF.db.get('entryCovers', entry.id);
  return (rec && rec.image) || (entry.coverThumb || '');
};

WF.clamp = function (v, min, max) { return Math.min(max, Math.max(min, v)); };

/* 图片压缩：最长边超过 maxSide 或体积偏大时缩放转 JPEG，用于封面/插图入库前瘦身 */
WF.compressImage = function (dataUrl, maxSide, quality) {
  return new Promise(function (res) {
    const img = new Image();
    img.onload = function () {
      try {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height));
        if (k >= 1 && dataUrl.length < 400000) {
          if (dataUrl.indexOf("data:image/webp") === 0) { res(dataUrl); return; }
          var c0 = document.createElement("canvas");
          c0.width = img.width; c0.height = img.height;
          c0.getContext("2d").drawImage(img, 0, 0);
          var webp0 = c0.toDataURL("image/webp", quality || 0.85);
          res(webp0.indexOf("data:image/webp") === 0 && webp0.length < dataUrl.length ? webp0 : dataUrl);
          return;
        }
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        /* WebP 优先（同画质体积约 -30%），浏览器不支持时回落 JPEG */
        const webpUrl = c.toDataURL('image/webp', quality || 0.85);
        res(webpUrl.indexOf('image/webp') === 0 ? webpUrl : c.toDataURL('image/jpeg', quality || 0.85));
      } catch (e) { res(dataUrl); }
    };
    img.onerror = function () { res(dataUrl); };
    img.src = dataUrl;
  });
};

/* 缩略图引擎：优先 createImageBitmap 离线程解码+缩放（不卡主线程），降级 Image+canvas */
WF.thumb = (function () {
  const cache = new Map();
  function finish(t, cb) { cb(t); }
  function viaBitmap(src, maxW, cb) {
    fetch(src).then(function (r) { return r.blob(); }).then(function (blob) {
      if (!self.createImageBitmap) throw new Error('no createImageBitmap');
      return createImageBitmap(blob, { resizeWidth: maxW, resizeQuality: 'medium' });
    }).then(function (bmp) {
      const c = document.createElement('canvas');
      c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      bmp.close && bmp.close();
      const t = c.toDataURL('image/jpeg', 0.72);
      cache.set(src, t);
      finish(t, cb);
    }).catch(function () { viaImage(src, maxW, cb); });
  }
  function viaImage(src, maxW, cb) {
    const img = new Image();
    img.onload = function () {
      try {
        const k = Math.min(1, maxW / (img.width || maxW));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((img.width || maxW) * k));
        c.height = Math.max(1, Math.round((img.height || maxW * 0.7) * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const t = c.toDataURL('image/jpeg', 0.72);
        cache.set(src, t);
        finish(t, cb);
      } catch (e) { finish(src, cb); }
    };
    img.onerror = function () { finish(src, cb); };
    img.src = src;
  }
  return function (src, maxW, cb) {
    if (!src) { cb(''); return; }
    const hit = cache.get(src);
    if (hit) { cb(hit); return; }
    if (typeof fetch === 'function' && self.createImageBitmap) viaBitmap(src, maxW, cb);
    else viaImage(src, maxW, cb);
  };
})();

WF.fmtDate = function (ts) {
  const d = new Date(ts || Date.now());
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
};

WF.readFileAsDataURL = function (file) {
  return new Promise(function (res, rej) {
    const r = new FileReader();
    r.onload = function () { res(r.result); };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
};

/* 统一导出：桌面=系统另存为对话框（可选位置）；手机=系统分享面板（可选目标：保存到文件/网盘/微信…）；
   兜底=传统浏览器下载（默认下载目录）。内容支持字符串或 Blob，全部导出路径共用 */
/* O-100 meta 写入防抖（同键高频写合并为最后一次） */
WF.metaSetSoon = function (key, value, delay) {
  clearTimeout(WF.metaSetSoon._t = WF.metaSetSoon._t || {});
  const T = WF.metaSetSoon._t;
  clearTimeout(T[key]);
  T[key] = setTimeout(function () { WF.db.metaSet(key, value); }, delay || 600);
};

/* O-68 相对时间 / O-90 千分位 */
WF.fmtRel = function (ts) {
  const d2 = Date.now() - (ts || 0);
  if (d2 < 60000) return '刚刚';
  if (d2 < 3600000) return Math.round(d2 / 60000) + ' 分钟前';
  if (d2 < 86400000) return Math.round(d2 / 3600000) + ' 小时前';
  if (d2 < 7 * 86400000) return Math.round(d2 / 86400000) + ' 天前';
  return WF.fmtDate(ts);
};
WF.fmtN = function (n) { return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };

WF.download = async function (filename, text, mime) {
  const ext = (String(filename).split('.').pop() || 'txt').toLowerCase();
  const mimeMap = { json: 'application/json', md: 'text/markdown;charset=utf-8', html: 'text/html;charset=utf-8', csv: 'text/csv;charset=utf-8', doc: 'application/msword', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', epub: 'application/epub+zip', txt: 'text/plain;charset=utf-8' };
  mime = mime || mimeMap[ext] || 'application/octet-stream';
  const blob = text instanceof Blob ? text : new Blob([text], { type: mime });
  const IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  /* Additive result API: saved = confirmed file write; shared/dispatched are hand-offs,
     not proof of persistence. Existing callers may continue ignoring the result.
     Cancellation never falls through to another save UI; terminal failures reject. */
  function outcome(method, extra) {
    return Object.assign({ saved: false, cancelled: false, method: method, filename: filename, bytes: blob.size, mime: blob.type || mime }, extra);
  }
  function cancelled(e) {
    return !!e && (e.name === 'AbortError' || /^(?:USER_)?CANCEL(?:LED|ED)?$/i.test(String(e.code || '')) || /已取消|\bcancel(?:led|ed)\b/i.test(String(e.message || e)));
  }
    /* 桌面：系统另存为对话框 */
    if (!IS_MOBILE && window.showSaveFilePicker) {
      let handle;
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: '文件', accept: { [String(mime).split(';')[0]]: ['.' + ext] } }]
        });
      } catch (e) {
        if (cancelled(e)) return outcome('file-picker', { cancelled: true });
        /* Picker unavailable → traditional download; a selected file's write errors reject. */
      }
      if (handle) {
        const w = await handle.createWritable();
        try { await w.write(blob); await w.close(); }
        catch (e) { try { if (w.abort) await w.abort(); } catch (_) {} throw e; }
        WF.toast('已保存：' + handle.name, 'ok');
        return outcome('file-picker', { saved: true, name: handle.name });
      }
    }
    /* 手机：原生 SAF 保存对话框——系统文件浏览器选位置（首选） */
    if (IS_MOBILE && window.Capacitor && Capacitor.Plugins && Capacitor.Plugins.FileSaver) {
      try {
        const b64 = await new Promise(function (res, rej) {
          const fr = new FileReader();
          const timer = setTimeout(function () { finish(new Error('文件读取超时')); try { fr.abort(); } catch (_) {} }, 30000);
          function finish(err, value) {
            clearTimeout(timer); fr.onload = fr.onerror = fr.onabort = null;
            if (err) rej(err); else res(value);
          }
          fr.onload = function () {
            const value = String(fr.result).split(',')[1] || '';
            if (!value && blob.size) finish(new Error('文件读取失败')); else finish(null, value);
          };
          fr.onerror = fr.onabort = function () { finish(new Error('文件读取失败')); };
          try { fr.readAsDataURL(blob); } catch (e) { finish(e); }
        });
        const r = await Capacitor.Plugins.FileSaver.saveFile({ name: filename, data: b64, mime: String(mime).split(';')[0] });
        if (r && (r.cancelled || r.canceled)) return outcome('native', { cancelled: true });
        if (r && r.saved === false) throw new Error('文件保存失败');
        WF.toast(r && r.fallback ? '已保存到下载文件夹（此设备 SAF 授权受限，已自动改走系统下载通道）' : '已保存到所选位置', 'ok');
        return outcome('native', { saved: true, fallback: !!(r && r.fallback), uri: r && r.uri });
      } catch (e) {
        if (cancelled(e)) return outcome('native', { cancelled: true }); /* 用户取消 */
        /* 插件失败 → 分享面板 */
      }
    }
    /* 手机：系统分享面板（备用） */
    if (IS_MOBILE && navigator.share) {
      try {
        const file = new File([blob], filename, { type: blob.type });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          WF.toast('已通过系统分享导出', 'ok');
          return outcome('share', { shared: true });
        }
      } catch (e) {
        if (cancelled(e)) return outcome('share', { cancelled: true }); /* 用户取消分享 */
        /* 分享不可用 → 传统下载 */
      }
    }
  /* Browser click only confirms dispatch, never that a user kept the file. */
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  try {
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
  } catch (e) { URL.revokeObjectURL(url); a.remove(); throw e; }
  setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 800);
  return outcome('browser', { dispatched: true });
};

WF.toast = function (msg, type) {
  const box = document.getElementById('toasts');
  /* 堆叠上限：同屏最多 4 条，超出移除最旧的 */
  while (box.children.length >= 4) box.removeChild(box.firstChild);
  const t = document.createElement('div');
  t.className = 'toast ' + (type || '');
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(function () { t.classList.add('show'); }, 10);
  setTimeout(function () {
    t.classList.remove('show');
    setTimeout(function () { t.remove(); }, 320);
  }, 2600);
};

/* 动作注册表：全局事件委托按名字分发 */
WF.actions = {};
WF.roles = {};
WF.action = function (name, fn) { WF.actions[name] = fn; };
WF.role = function (name, fn) { WF.roles[name] = fn; };

/* ---------- 表单弹窗：fields=[{name,label,type,value,options,required,placeholder,onChange,rows,step,accept}] ---------- */
WF.openFormModal = function (opts) {
  const fields = opts.fields || [];
  return new Promise(function (resolve) {
    const dlg = document.getElementById('wf-dialog');
    const token = (dlg.__wfToken || 0) + 1;
    dlg.__wfToken = token;
    let result = null;
    let submitted = false;
    let html = '<form class="dlg-form"><h3>' + WF.esc(opts.title) + '</h3>';
    fields.forEach(function (f) {
      const v = f.value == null ? '' : f.value;
      html += '<label class="dlg-label">' + WF.esc(f.label || f.name) + (f.required ? ' <span class="req">*</span>' : '');
      if (f.type === 'datalist') {
        /* 输入框 + 预设下拉（可自由输入，也可点选常用项） */
        const dlId = 'wf-dl-' + f.name;
        html += '<input type="text" name="' + f.name + '" value="' + WF.esc(v) + '" placeholder="' + WF.esc(f.placeholder || '') + '" list="' + dlId + '">' +
          '<datalist id="' + dlId + '">' + (f.options || []).map(function (o) { return '<option value="' + WF.esc(o) + '">'; }).join('') + '</datalist>';
      } else if (f.type === 'select') {
        html += '<select name="' + f.name + '">' + (f.options || []).map(function (o) {
          return '<option value="' + WF.esc(o.value) + '"' + (String(o.value) === String(v) ? ' selected' : '') + '>' + WF.esc(o.label) + '</option>';
        }).join('') + '</select>';
      } else if (f.type === 'checkbox') {
        html = html.slice(0, html.lastIndexOf('<label class="dlg-label">')) +
          '<label class="dlg-label dlg-check"><input type="checkbox" name="' + f.name + '"' + (v ? ' checked' : '') + '> ' +
          WF.esc(f.label || f.name) + '</label>';
      } else if (f.type === 'textarea') {
        html += '<textarea name="' + f.name + '" rows="' + (f.rows || 6) + '" placeholder="' + WF.esc(f.placeholder || '') + '">' + WF.esc(v) + '</textarea>';
      } else if (f.type === 'color') {
        html += '<input type="color" name="' + f.name + '" value="' + WF.esc(v || '#7c6cff') + '">';
      } else if (f.type === 'file') {
        html += '<input type="file" name="' + f.name + '" accept="' + WF.esc(f.accept || 'image/*') + '">';
      } else if (f.type === 'number') {
        html += '<input type="number" name="' + f.name + '" value="' + WF.esc(v) + '" step="' + (f.step || '1') + '">';
      } else {
        html += '<input type="text" name="' + f.name + '" value="' + WF.esc(v) + '" placeholder="' + WF.esc(f.placeholder || '') + '">';
      }
      html += '</label>';
    });
    html += '<div class="dlg-btns">' +
      '<button type="button" class="btn" data-close>取消</button>' +
      '<button type="submit" class="btn primary">' + WF.esc(opts.submitText || '保存') + '</button></div></form>';
    dlg.innerHTML = html;
    dlg.showModal();

    const form = dlg.querySelector('form');
    fields.forEach(function (f) {
      if (f.onChange) {
        const el = form.elements[f.name];
        if (el) el.addEventListener('change', function () { f.onChange(el.value, form); });
      }
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const out = {};
      let missing = null;
      const finish = function () {
        for (const f of fields) {
          if (f.required && (out[f.name] === '' || out[f.name] == null)) { missing = f.label || f.name; break; }
        }
        if (missing) { WF.toast('请填写：' + missing, 'warn'); return; }
        submitted = true;
        result = out;
        /* 先 resolve 再 close：部分 WebView（Android WebView、内嵌预览）不派发
           dialog 的 close 事件，依赖 onclose 解析会让弹窗假死 */
        try { resolve(out); } catch (eRes) { /* 忽略 */ }
        dlg.close();
      };
      const collect = function () {
        for (const f of fields) {
          const el = form.elements[f.name];
          if (f.type === 'file') {
            const file = el.files && el.files[0];
            /* Opt-in raw files let callers own progress, timeout and cancellation. */
            if (f.raw) { out[f.name] = file || null; continue; }
            if (file && file.size > 5 * 1024 * 1024) WF.toast('⚠️ 图片超过 5MB，建议压缩后再上传（会自动生成缩略图）', 'warn');
            if (file) {
              WF.readFileAsDataURL(file).then(function (url) {
                out[f.name] = url; finish();
              });
              return false; /* 异步续跑 */
            }
            out[f.name] = null;
          } else if (f.type === 'number') {
            out[f.name] = el.value === '' ? '' : Number(el.value);
          } else if (f.type === 'checkbox') {
            out[f.name] = !!el.checked;
          } else {
            out[f.name] = typeof el.value === 'string' ? el.value.trim() : el.value;
          }
        }
        return true;
      };
      if (collect() !== false) finish();
    });

    dlg.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { dlg.close(); });
    });
    /* 延迟一拍再挂 onclose：连续弹窗时上一个弹窗排队的 close 事件
       会命中新弹窗（token 相同）被误判为取消 → resolve(null) 假死 */
    dlg.onclose = null;
    setTimeout(function () {
      dlg.onclose = function () {
        if (dlg.__wfToken !== token) return;
        dlg.onclose = null;
        if (!submitted) resolve(null); /* Esc / 程序化取消兜底（提交路径已在 finish 中 resolve） */
      };
    }, 0);
  });
};

/* ---------- 通用按钮弹窗：buttons=[{label,value,kind}] ---------- */
WF.actionDialog = function (title, html, buttons) {
  return new Promise(function (resolve) {
    const dlg = document.getElementById('wf-dialog');
    let result = null;
    let done = false;
    const token = (dlg.__wfToken || 0) + 1;
    dlg.__wfToken = token;
    dlg.innerHTML = '<div class="dlg-body"><h3>' + WF.esc(title) + '</h3>' +
      '<div class="help-md">' + html + '</div>' +
      '<div class="dlg-actions">' + buttons.map(function (b, i) {
        return '<button class="btn ' + (b.kind || '') + '" data-i="' + i + '">' + WF.esc(b.label) + '</button>';
      }).join('') + '</div></div>';
    dlg.showModal();
    dlg.querySelectorAll('[data-i]').forEach(function (b) {
      b.addEventListener('click', function () {
        done = true;
        result = buttons[Number(b.dataset.i)].value;
        try { resolve(result); } catch (eRes) { /* 忽略 */ }
        dlg.close();
      });
    });
    dlg.onclose = null;
    setTimeout(function () {
      dlg.onclose = function () {
        if (dlg.__wfToken !== token) return;
        dlg.onclose = null;
        if (!done) resolve(null); /* Esc 兜底（按钮路径已直接 resolve） */
      };
    }, 0);
  });
};

WF.confirm = function (msg) {
  return WF.actionDialog('请确认', '<p>' + WF.esc(msg) + '</p>', [
    { label: '取消', value: null, kind: 'ghost' },
    { label: '确定', value: true, kind: 'danger' }
  ]);
};
