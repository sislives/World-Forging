/* ============ 世界锻造 · 地图生成 Worker ============
   生成全程在子线程运行：主线程零卡顿，进度实时回报。
   输出 JPEG dataURL（FileReaderSync），数据形状与主线程同步路径完全一致。 */
importScripts('mapgen-core.js' + self.location.search);

self.onerror = function (msg, file, line) {
  self.postMessage({ type: 'error', message: 'worker内部: ' + String(msg) + ' @' + String(file || '').split('/').pop() + ':' + line });
};

self.onmessage = function (ev) {
  var p = (ev.data && ev.data.payload) || {};
  var run = function (res2) {
    return WFMapGen.generate(p.mapName, p.locations, p.style, p.seed, p.factions, res2, {
      createCanvas: function (w, h) { return new OffscreenCanvas(w, h); },
      visualStyle: p.visualStyle,
      lang: p.lang,
      onProgress: function (pc, msg) { self.postMessage({ type: 'progress', p: pc, msg: msg }); }
    });
  };
  var out;
  try { out = run(!!p.res2); }
  catch (e1) { self.postMessage({ type: 'error', message: String(e1 && e1.message || e1) }); return; }
  self.postMessage({ type: 'progress', p: 98, msg: '正在编码地图图像…' });
  out.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.84 }).then(function (b) {
    try {
      var fr = new FileReaderSync();
      self.postMessage({ type: 'done', out: { image: fr.readAsDataURL(b), w: out.w, h: out.h, markers: out.markers, diag: out.diag, terrain: out.terrain, visualStyle: out.visualStyle } });
    } catch (e3) {
      self.postMessage({ type: 'error', message: String(e3 && e3.message || e3) });
    }
  }).catch(function (e4) {
    self.postMessage({ type: 'error', message: String(e4 && e4.message || e4) });
  });
};
