/* ============ 世界锻造 · 图谱力导向布局 Worker ============
   与 graph.js 主线程 layoutIterations 完全同一套数学：
   网格分桶斥力（CELL=320）+ 边弹簧 + 向心力 + 温度冷却。
   >800 节点时由主线程调用，迭代全程子线程运行。 ============ */
self.onmessage = function (ev) {
  const d = ev.data || {};
  const pts = d.pts || [];
  const edges = d.edges || [];
  const ITER = d.iter || 90;
  const n = pts.length;
  const CELL = 320, CELL2 = CELL * CELL;
  const useGrid = n > 120;
  for (let it = 0; it < ITER; it++) {
    const temp = 1 - it / ITER;
    const tK = 0.18 + temp * temp * 2.4;
    if (useGrid) {
      const grid = new Map();
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(pts[i][0] / CELL) + 4096, gy = Math.floor(pts[i][1] / CELL) + 4096;
        const key = gx * 8192 + gy;
        const arr = grid.get(key);
        if (arr) arr.push(i); else grid.set(key, [i]);
      }
      for (let i = 0; i < n; i++) {
        const ax = pts[i][0], ay = pts[i][1];
        const gx = Math.floor(ax / CELL) + 4096, gy = Math.floor(ay / CELL) + 4096;
        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            const cell = grid.get((gx + ox) * 8192 + (gy + oy));
            if (!cell) continue;
            for (let ci = 0; ci < cell.length; ci++) {
              const j = cell[ci];
              if (j <= i) continue;
              let dx = ax - pts[j][0], dy = ay - pts[j][1];
              let d2 = dx * dx + dy * dy;
              if (d2 >= CELL2) continue;
              if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
              const dist = Math.sqrt(d2);
              const f = Math.min((320 - dist) * 0.028, 8) * tK / dist;
              pts[i][0] += dx * f; pts[i][1] += dy * f;
              pts[j][0] -= dx * f; pts[j][1] -= dy * f;
            }
          }
        }
      }
    } else {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          let dx = pts[i][0] - pts[j][0], dy = pts[i][1] - pts[j][1];
          let d2 = dx * dx + dy * dy;
          if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
          const dist = Math.sqrt(d2);
          const f = Math.min((320 - dist) * 0.028, 8) * tK / dist;
          if (dist < 320) {
            pts[i][0] += dx * f; pts[i][1] += dy * f;
            pts[j][0] -= dx * f; pts[j][1] -= dy * f;
          }
        }
      }
    }
    edges.forEach(function (e) {
      const a = pts[e[0]], b = pts[e[1]];
      if (!a || !b) return;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const dist = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const f = (dist - 150) * 0.02 * tK;
      a[0] += dx / dist * f; a[1] += dy / dist * f;
      b[0] -= dx / dist * f; b[1] -= dy / dist * f;
    });
    for (let i = 0; i < n; i++) {
      pts[i][0] += (600 - pts[i][0]) * 0.012;
      pts[i][1] += (400 - pts[i][1]) * 0.012;
    }
  }
  self.postMessage({ pts: pts });
};
