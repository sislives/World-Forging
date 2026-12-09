/* ============ 世界锻造 · 导入分析 Worker ============
   大文档（>80KB）的规则分析在子线程运行：主线程零阻塞，失败自动回退主线程。 */
importScripts('analyze-core.js' + self.location.search);

self.onmessage = function (ev) {
  var d = ev.data || {};
  try {
    var items = WFAnalyze.ruleAnalyze(d.text || '', d.types || []);
    self.postMessage({ type: 'done', items: items });
  } catch (e) {
    self.postMessage({ type: 'error', message: String(e && e.message || e) });
  }
};
