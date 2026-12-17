/* ============ 世界锻造 · 地图生成核心（主线程同步兜底与 Worker 共用同一份代码） ============
   环境无关：画布由 env.createCanvas(w,h) 提供（主线程=canvas / Worker=OffscreenCanvas），
   返回 { canvas, w, h, markers, diag }，由调用方负责 JPEG 编码。 */
(function (root) {
  'use strict';
  function uid() { return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function hex2rgb(h) { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function rgb2hex(r, gg, b) { return '#' + [r, gg, b].map(function (v) { return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'); }).join(''); }
  function mixWhite(h, k) { const rgb = hex2rgb(h); return rgb2hex(rgb[0] + (255 - rgb[0]) * k, rgb[1] + (255 - rgb[1]) * k, rgb[2] + (255 - rgb[2]) * k); }

  const CONTOURS = [
    [0, 'rgba(28,64,98,.64)', 1.5, null],
    [-.05, 'rgba(255,255,255,.34)', 1, [6, 8]],
    [-.10, 'rgba(255,255,255,.24)', .9, [5, 10]],
    [-.15, 'rgba(255,255,255,.16)', .8, null],
    [.07, 'rgba(84,68,48,.32)', .8, null],
    [.15, 'rgba(84,68,48,.38)', .9, null],
    [.24, 'rgba(84,68,48,.44)', 1, null],
    [.33, 'rgba(84,68,48,.48)', 1.1, null],
    [.41, 'rgba(79,73,74,.5)', 1, null],
    [.45, 'rgba(91,91,100,.48)', .9, null]
  ];
  function relativeElevation(e, sea) { return e - sea; }
  function reliefHeight(e, sea, water, width) {
    return water ? 0 : Math.max(0, relativeElevation(e, sea)) / Math.max(1 / 255, 1 - sea) * width * .065;
  }
  function terrainBand(e, sea, water) {
    const rise = relativeElevation(e, sea);
    if (water === 2) return 3;
    if (water) return rise < CONTOURS[3][0] ? 0 : rise < CONTOURS[1][0] ? 1 : 2;
    for (let i = CONTOURS.length - 1; i >= 4; i--) {
      if (rise >= CONTOURS[i][0] - 1e-9) return i + 1;
    }
    return 4;
  }

  function drawContours(g, elevations, cols, rows, dx, dy, sea, scale = 1, visualStyle = 'classic') {
    const levels = CONTOURS.map(function (lv) { return sea + lv[0]; });
    const palette = visualStyle === 'parchment'
      ? ['rgba(72,64,48,.74)','rgba(255,255,255,.22)','rgba(255,255,255,.16)','rgba(255,255,255,.10)','rgba(91,67,42,.48)','rgba(91,67,42,.32)','rgba(91,67,42,.58)','rgba(91,67,42,.35)','rgba(75,61,53,.66)','rgba(75,61,53,.40)']
      : visualStyle === 'paper'
        ? ['rgba(57,84,88,.78)','rgba(255,255,255,.26)','rgba(255,255,255,.18)','rgba(255,255,255,.12)','rgba(79,105,86,.50)','rgba(79,105,86,.30)','rgba(79,105,86,.58)','rgba(79,105,86,.34)','rgba(73,82,78,.62)','rgba(73,82,78,.38)']
        : visualStyle === 'nautical'
          ? ['rgba(34,74,94,.88)','rgba(226,244,244,.28)','rgba(226,244,244,.20)','rgba(226,244,244,.14)','rgba(62,89,86,.62)','rgba(62,89,86,.38)','rgba(62,89,86,.68)','rgba(62,89,86,.42)','rgba(52,71,82,.70)','rgba(52,71,82,.45)']
          : ['rgba(28,64,98,.82)','rgba(255,255,255,.30)','rgba(255,255,255,.22)','rgba(255,255,255,.14)','rgba(84,68,48,.48)','rgba(84,68,48,.30)','rgba(84,68,48,.58)','rgba(84,68,48,.36)','rgba(79,73,74,.66)','rgba(79,73,74,.42)'];
    const paths = levels.map(function () { return new Path2D(); });
    for (let y = 0; y < rows - 1; y++) for (let x = 0; x < cols - 1; x++) {
      const i = y * cols + x;
      const a = elevations[i], b = elevations[i + 1], c = elevations[i + cols + 1], d = elevations[i + cols];
      const lo = Math.min(a, b, c, d), hi = Math.max(a, b, c, d);
      const px = x * dx, py = y * dy;
      for (let j = 0; j < levels.length; j++) {
        const t = levels[j];
        if (t <= lo || t > hi) continue;
        const mask = (a >= t ? 8 : 0) | (b >= t ? 4 : 0) | (c >= t ? 2 : 0) | (d >= t ? 1 : 0);
        const path = paths[j];
        const f = function (v, w) { return v === w ? 0 : (t - v) / (w - v); };
        const T = [px + f(a, b) * dx, py], R = [px + dx, py + f(b, c) * dy];
        const B = [px + f(d, c) * dx, py + dy], L = [px, py + f(a, d) * dy];
        const seg = function (p, q) { path.moveTo(p[0], p[1]); path.lineTo(q[0], q[1]); };
        switch (mask) {
          case 1: case 14: seg(L, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(L, R); break;
          case 4: case 11: seg(T, R); break;
          case 6: case 9: seg(T, B); break;
          case 7: case 8: seg(T, L); break;
          case 5: case 10:
            if (((a + b + c + d) / 4 >= t) === (mask === 5)) { seg(T, L); seg(B, R); }
            else { seg(T, R); seg(L, B); }
            break;
        }
      }
    }
    g.save();
    CONTOURS.forEach(function (lv, i) {
      const underwater = i < 4;
      if (underwater && visualStyle !== 'nautical' && i !== 0) return;
      const major = i === 0 || i === 4 || i === 6 || i === 8;
      g.strokeStyle = palette[i]; g.lineWidth = (major ? lv[2] * 1.35 : lv[2] * .72) * scale;
      g.setLineDash(lv[3] && !major ? lv[3].map(function (n) { return n * scale; }) : []);
      g.stroke(paths[i]);
    });
    g.restore();
  }

function autoMapImageImpl(mapName, locations, style, seed, factions, res2, env, visualStyle) {
  env = env || { createCanvas: function (w, h) { return new OffscreenCanvas(w, h); } };
  visualStyle = visualStyle || env.visualStyle || 'classic';
  if (['classic', 'parchment', 'paper', 'nautical'].indexOf(visualStyle) === -1) visualStyle = 'classic';
  const PAPER = visualStyle === 'parchment' ? { base: '#e3cf9e', ink: '#55432c', shore: '#775e3f', border: '#56432d', water: '#5688a0' }
    : visualStyle === 'paper' ? { base: '#eef1eb', ink: '#39483f', shore: '#587063', border: '#53645c', water: '#78aebd' }
    : visualStyle === 'nautical' ? { base: '#d3e2df', ink: '#254c63', shore: '#385b6a', border: '#315466', water: '#276e94' }
    : { base: '#dfcea2', ink: '#3c3125', shore: '#6b5a3f', border: '#6b5a3f', water: '#3a6a9c' };
  const printStyle = visualStyle === 'parchment' || visualStyle === 'paper' || visualStyle === 'nautical';
  const decorRand = (function () { let x = hashSeed(String(mapName) + '|decor|' + (seed || 0)) || 1; return function () { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; })();
  /* ============ 架空地图模拟器 · 精致版 v3 ============
     1200×750 高度场 | 3200×2000 输出（逻辑坐标 1600×1000 × 2 倍超采样） |
     山体阴影+大陆投影 | 分支河流+河口三角洲 | 山脉脊线链 | 自动城镇 | 盆地 |
     海岸泡沫渐变 | 生物群系森林簇 | 势力范围色域 | 等高线 | 罗盘/比例尺/图例/注记/暗角 */
  /* 逻辑坐标系固定 1600×1000：所有尺寸/字号按此标注，输出时整体超采样放大 */
  const W = 1600, H = 1000;
  /* 自适应分辨率：
     桌面按设备内存选档（≥8GB→4 倍 6400×4000；其余 3 倍）。
     手机（Android/iOS WebView）固定 2 倍 3200×2000——
     更高档的巨型画布（57~102MB×3）会超出手机 WebView 内存上限导致闪退。 */
  const IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  let RES = 3;                                  /* 桌面默认 3 档 4800×3000 */
  if (IS_MOBILE) RES = 1;                       /* 手机固定 1 档 1600×1000 */
  try {
    if (!IS_MOBILE && (navigator.deviceMemory || 4) >= 8) RES = 4;
  } catch (e) { /* ignore */ }
  if (res2 && !IS_MOBILE) RES = 2;              /* 桌面降级重试：3200×2000 */
  const GW = (res2 || IS_MOBILE) ? 1200 : 1500;
  const GH = (res2 || IS_MOBILE) ? 750 : 938;
  const SEA = 128 / 255; /* 与保存到地形网格的海平面字节一致 */
  let c = null, g = null;
  while (RES >= (IS_MOBILE ? 1 : 2) && !c) {
    try {
      c = env.createCanvas(W * RES, H * RES);
      g = c.getContext('2d');
      if (!g) throw new Error('no 2d ctx');
      g.scale(RES, RES);
    } catch (e) {
      c = null; g = null; RES--;
    }
  }
  if (!c || !g) throw new Error('画布创建失败');

  function hashSeed(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t2 = Math.imul(a ^ a >>> 15, 1 | a);
      t2 = (t2 + Math.imul(t2 ^ (t2 >>> 7), 61 | t2)) ^ t2;
      return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rand = mulberry32(hashSeed(String(mapName) + '|' + (locations || []).map(function (l) { return l.name; }).join('|') + '|' + (factions || []).map(function (f) { return f.name; }).join(',') + '|' + (seed || 0)));

  /* 装饰性自动城镇点位（提前声明：用户标记放置时也要避让） */
  const decorTowns = [];

  /* ---------- 高度场（桌面 1500×938 / 手机或降级 1200×750，随输出分辨率加密） ---------- */
  if (env.onProgress) env.onProgress(4, '正在塑造大陆高度场…');
  const GSTEP = Math.max(2, Math.round(GW / 400)); /* 饰物/纹理的网格步长：随网格密度缩放，保持物理密度不变 */
  const HSTEP = Math.max(3, Math.round(3 * GW / 800)); /* 晕滃/泡沫步长 */
  const CW = W / GW, CH = H / GH;
  const FW = [8, 17, 35, 72, 148, 300, 600], FH = [5, 11, 22, 45, 93, 188, 375];
  const AMP = [0.40, 0.24, 0.16, 0.10, 0.06, 0.045, 0.035];
  function makeLattice(fw, fh) {
    const L = new Float32Array(fw * fh);
    for (let i = 0; i < L.length; i++) L[i] = rand();
    return L;
  }
  function sample(L, fw, fh, u, v) {
    const x = u * (fw - 1), y = v * (fh - 1);
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const x1 = Math.min(x0 + 1, fw - 1), y1 = Math.min(y0 + 1, fh - 1);
    const fx = x - x0, fy = y - y0;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = L[y0 * fw + x0], b = L[y0 * fw + x1], cc = L[y1 * fw + x0], d = L[y1 * fw + x1];
    return a + (b - a) * sx + (cc - a) * sy + (a - b - cc + d) * sx * sy;
  }
  const oct = [], AMPs = [];
  for (let o = 0; o < FW.length; o++) { oct.push(makeLattice(FW[o], FH[o])); AMPs.push(AMP[o]); }
  const moist = [makeLattice(10, 8), makeLattice(25, 17), makeLattice(52, 34)];

  const E = new Float32Array(GW * GH);
  const M = new Float32Array(GW * GH);
  const blobs = [];
  if (style === 2) {
    const n = 4 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) blobs.push({ x: 0.18 + rand() * 0.64, y: 0.18 + rand() * 0.64, r: 0.14 + rand() * 0.13 });
  } else {
    blobs.push({ x: 0.5 + (rand() - 0.5) * 0.16, y: 0.5 + (rand() - 0.5) * 0.12, r: 0.42 + rand() * 0.06 });
    if (style !== 1 && rand() > 0.4) blobs.push({ x: 0.16 + rand() * 0.2, y: 0.2 + rand() * 0.6, r: 0.12 + rand() * 0.08 });
    if (style === 1) for (let i = 0; i < 3; i++) blobs.push({ x: rand() * 0.9 + 0.05, y: rand() * 0.9 + 0.05, r: 0.07 + rand() * 0.06 });
  }
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const u = x / (GW - 1), v = y / (GH - 1);
      let e = 0;
      for (let o = 0; o < oct.length; o++) e += sample(oct[o], FW[o], FH[o], u, v) * AMPs[o];
      let mask = 0;
      for (const b2 of blobs) {
        const dx = u - b2.x, dy = (v - b2.y) * 1.6;
        const d = Math.sqrt(dx * dx + dy * dy);
        mask = Math.max(mask, Math.max(0, 1 - d / b2.r));
      }
      mask = Math.pow(mask, 1.25);
      e = e * 0.58 + mask * 0.64;
      const edge = Math.min(u, 1 - u, v * 1.25, (1 - v) * 1.25);
      e -= Math.max(0, 0.15 - edge) * 1.7;
      E[y * GW + x] = e;
      M[y * GW + x] = sample(moist[0], 10, 8, u, v) * 0.5 + sample(moist[1], 25, 17, u, v) * 0.3 + sample(moist[2], 52, 34, u, v) * 0.2;
    }
  }
  let emin = 1e9, emax = -1e9;
  for (let i = 0; i < E.length; i++) { emin = Math.min(emin, E[i]); emax = Math.max(emax, E[i]); }
  for (let i = 0; i < E.length; i++) E[i] = (E[i] - emin) / (emax - emin || 1);

  /* 地表纹理噪声（预生成，着色时叠加，让大色块有纸面颗粒质感） */
  const NOISE = new Float32Array(GW * GH);
  for (let i = 0; i < NOISE.length; i++) NOISE[i] = rand() * 9 - 4.5;

  /* 海洋/湖泊 */
  const ocean = new Uint8Array(GW * GH);
  const q = [];
  for (let x = 0; x < GW; x++) { q.push(x, (GH - 1) * GW + x); }
  for (let y = 0; y < GH; y++) { q.push(y * GW, y * GW + GW - 1); }
  while (q.length) {
    const i = q.pop();
    if (ocean[i] || E[i] >= SEA) continue;
    ocean[i] = 1;
    const x = i % GW, y = (i / GW) | 0;
    if (x > 0) q.push(i - 1);
    if (x < GW - 1) q.push(i + 1);
    if (y > 0) q.push(i - GW);
    if (y < GH - 1) q.push(i + GW);
  }

  /* 湖泊识别：内陆封闭水域 */
  const lakeComp = new Int32Array(GW * GH).fill(-1);
  const lakes = [];
  for (let ls = 0; ls < GW * GH; ls++) {
    if (E[ls] >= SEA || ocean[ls] || lakeComp[ls] >= 0) continue;
    const lq = [ls]; lakeComp[ls] = lakes.length; let lsize = 0, lsx = 0, lsy = 0;
    for (let qi = 0; qi < lq.length; qi++) {
      const i2 = lq[qi]; lsize++; lsx += i2 % GW; lsy += (i2 / GW) | 0;
      const lx = i2 % GW, ly = (i2 / GW) | 0;
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        const nx = lx + d[0], ny = ly + d[1];
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) return;
        const ni = ny * GW + nx;
        if (E[ni] < SEA && !ocean[ni] && lakeComp[ni] < 0) { lakeComp[ni] = lakes.length; lq.push(ni); }
      });
    }
    lakes.push({ size: lsize, cx: lsx / lsize, cy: lsy / lsize });
  }
  lakes.sort(function (a, b2) { return b2.size - a.size; });

  /* 大陆包围盒与质心：方位语义（north/south/east/west/center）以此为基准，
     而非整幅画框——大陆在图中偏移时方位依然正确 */
  let lminU = 1, lmaxU = 0, lminV = 1, lmaxV = 0, landCnt = 0, landCx = 0, landCy = 0;
  for (let i = 0; i < GW * GH; i++) {
    if (E[i] >= SEA) {
      const u = (i % GW) / (GW - 1), v = ((i / GW) | 0) / (GH - 1);
      if (u < lminU) lminU = u; if (u > lmaxU) lmaxU = u;
      if (v < lminV) lminV = v; if (v > lmaxV) lmaxV = v;
      landCx += u; landCy += v; landCnt++;
    }
  }
  if (landCnt) { landCx /= landCnt; landCy /= landCnt; }
  const LAND_B = { lu: lminU + (lmaxU - lminU) * 0.26, ru: lminU + (lmaxU - lminU) * 0.74, tv: lminV + (lmaxV - lminV) * 0.26, bv: lminV + (lmaxV - lminV) * 0.74 };

  /* ---------- 地形底图（含山体阴影） ---------- */
  if (env.onProgress) env.onProgress(22, '正在铺设地形底图与山体阴影…');
  const off = env.createCanvas(GW, GH);
  const og = off.getContext('2d');
  const img = og.createImageData(GW, GH);
  const STOPS = visualStyle === 'nautical' ? [
    [0.0,[16,54,86]],[0.34,[35,86,119]],[0.45,[80,135,158]],[0.478,[148,190,190]],
    [0.5,[218,220,195]],[0.535,[186,206,181]],[0.575,[151,190,166]],[0.63,[122,175,153]],
    [0.69,[100,155,147]],[0.75,[129,153,144]],[0.8,[158,157,143]],[0.85,[160,151,144]],
    [0.89,[151,159,163]],[0.93,[204,213,210]],[0.965,[244,246,240]]
  ] : visualStyle === 'paper' ? [
    [0.0,[42,83,104]],[0.34,[72,122,143]],[0.45,[130,172,180]],[0.478,[180,205,194]],
    [0.5,[226,225,197]],[0.535,[208,216,179]],[0.575,[182,204,158]],[0.63,[157,194,145]],
    [0.69,[133,176,137]],[0.75,[155,169,145]],[0.8,[174,163,145]],[0.85,[170,155,149]],
    [0.89,[159,165,166]],[0.93,[207,213,209]],[0.965,[247,248,242]]
  ] : visualStyle === 'parchment' ? [
    [0.0,[37,65,81]],[0.34,[63,93,105]],[0.45,[130,158,153]],[0.478,[177,190,168]],
    [0.5,[224,204,157]],[0.535,[204,194,142]],[0.575,[175,179,126]],[0.63,[149,166,113]],
    [0.69,[126,153,107]],[0.75,[146,145,111]],[0.8,[164,139,112]],[0.85,[158,130,119]],
    [0.89,[150,142,139]],[0.93,[202,197,180]],[0.965,[239,232,211]]
  ] : [
    [0.0,[24,62,102]],[0.34,[55,104,145]],[0.45,[108,157,179]],[0.478,[154,193,198]],
    [0.5,[224,211,170]],[0.535,[199,202,151]],[0.575,[166,190,131]],[0.63,[137,178,119]],
    [0.69,[112,159,111]],[0.75,[139,153,119]],[0.80,[158,145,120]],[0.85,[157,139,128]],
    [0.89,[150,146,143]],[0.93,[190,194,194]],[0.965,[245,247,246]]
  ];
  function colAt(e, m) {
    let a = STOPS[0], b2 = STOPS[STOPS.length - 1];
    for (let i = 0; i < STOPS.length - 1; i++) {
      if (e >= STOPS[i][0] && e <= STOPS[i + 1][0]) { a = STOPS[i]; b2 = STOPS[i + 1]; break; }
    }
    const k = (e - a[0]) / ((b2[0] - a[0]) || 1);
    let r = a[1][0] + (b2[1][0] - a[1][0]) * k;
    let gg = a[1][1] + (b2[1][1] - a[1][1]) * k;
    let b3 = a[1][2] + (b2[1][2] - a[1][2]) * k;
    if (e > 0.53 && e < 0.85) {
      const dry = Math.max(0, Math.min(1, (0.5 - m) * 2.2));
      r += (214 - r) * dry * 0.55; gg += (188 - gg) * dry * 0.5; b3 += (128 - b3) * dry * 0.55;
    }
    return [r, gg, b3];
  }
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = y * GW + x;
      const e = E[i];
      let r, gg, b3;
      if (e < SEA) {
        if (!ocean[i]) { r = hex2rgb(PAPER.water)[0]; gg = hex2rgb(PAPER.water)[1]; b3 = hex2rgb(PAPER.water)[2]; }
        else {
          const d = (SEA - e) / SEA;
          /* 连续渐变与 5 档分层混合：深海等深线色带隐约可见 */
          const lv = Math.floor(d * 5) / 5;
          r = (88 - d * 56) * 0.6 + (88 - lv * 56) * 0.4;
          gg = (156 - d * 64) * 0.6 + (156 - lv * 64) * 0.4;
          b3 = (204 - d * 54) * 0.6 + (204 - lv * 54) * 0.4;
        }
      } else {
        const col = colAt(e, M[i]);
        r = col[0]; gg = col[1]; b3 = col[2];
        /* Whittaker 气候着色：温度（纬度+海拔）×湿度 → 七色带与高程色融合 */
        const vvt = y / (GH - 1);
        const temp = (1 - Math.abs(vvt - 0.5) * 2) - Math.max(0, e - 0.5) * 1.15;
        if (e > 0.5 && e < 0.82) {
          let clim;
          if (temp < 0.16) clim = [212, 220, 224];
          else if (temp < 0.32) clim = [148, 166, 150];
          else if (M[i] < 0.33 && temp > 0.52) clim = [208, 188, 126];
          else if (M[i] < 0.45) clim = [186, 190, 126];
          else if (M[i] > 0.66 && temp > 0.58) clim = [72, 130, 80];
          else clim = [108, 158, 96];
          const cw2 = 0.42 * (1 - Math.max(0, (e - 0.72) / 0.1));
          r = r * (1 - cw2) + clim[0] * cw2;
          gg = gg * (1 - cw2) + clim[1] * cw2;
          b3 = b3 * (1 - cw2) + clim[2] * cw2;
        }
        /* 极地气候：靠近上下边缘的陆地渐变雪原 */
        const vv = y / (GH - 1);
        const pol = Math.max(0, (0.09 - vv) / 0.09, (vv - 0.9) / 0.1);
        if (pol > 0 && e < 0.9) {
          const pk = Math.min(1, pol * 1.3) * 0.85;
          r += (240 - r) * pk; gg += (244 - gg) * pk; b3 += (248 - b3) * pk;
        } else if (pol > 0 && e >= 0.9) {
          r += (252 - r) * pol * 0.5; gg += (253 - gg) * pol * 0.5; b3 += (255 - b3) * pol * 0.5;
        }
        const l = x > 0 ? E[i - 1] : e, rr2 = x < GW - 1 ? E[i + 1] : e;
        const u2 = y > 0 ? E[i - GW] : e, d2 = y < GH - 1 ? E[i + GW] : e;
        /* 多尺度山体阴影：细粒度坡向 + 大尺度地形起伏叠加，立体感更真实 */
        const dzx = (rr2 - l) * 8, dzy = (d2 - u2) * 8;
        const shFine = 1 - (dzx + dzy) * 0.9;
        const xl = Math.max(0, x - 9), xr2 = Math.min(GW - 1, x + 9);
        const yu2 = Math.max(0, y - 9), yd2 = Math.min(GH - 1, y + 9);
        const bdx = (E[y * GW + xr2] - E[y * GW + xl]) * 1.15;
        const bdy = (E[yd2 * GW + x] - E[yu2 * GW + x]) * 1.15;
        const shBroad = 1 - (bdx + bdy) * 0.5;
        let sh = shFine * 0.65 + shBroad * 0.35;
        sh = Math.max(0.5, Math.min(1.4, sh));
        /* 海岸描边：贴海陆地一圈暗棕缘，让海岸线更利落 */
        if ((x > 0 && ocean[i - 1]) || (x < GW - 1 && ocean[i + 1]) || (y > 0 && ocean[i - GW]) || (y < GH - 1 && ocean[i + GW])) {
          r *= 0.78; gg *= 0.76; b3 *= 0.72;
        }
        /* 湖岸描边：湖泊贴陆一圈深蓝缘 */
        if (!ocean[i] && ((x > 0 && E[i - 1] >= SEA) || (x < GW - 1 && E[i + 1] >= SEA) || (y > 0 && E[i - GW] >= SEA) || (y < GH - 1 && E[i + GW] >= SEA))) {
          r *= 0.8; gg *= 0.84; b3 *= 0.9;
        }
        /* 山体阴影应用 */
        r *= sh; gg *= sh; b3 *= sh;
        /* 地表纹理颗粒：细微噪声让大色块有纸面质感 */
        r += NOISE[i]; gg += NOISE[i] * 1.1; b3 += NOISE[i] * 0.8;
      }
      img.data[i * 4] = r; img.data[i * 4 + 1] = gg; img.data[i * 4 + 2] = b3; img.data[i * 4 + 3] = 255;
    }
  }
  og.putImageData(img, 0, 0);

  /* 主图合成与材质色板。 */
  g.fillStyle = PAPER.water; g.fillRect(0, 0, W, H);
  g.save();
  g.globalAlpha = 0.32;
  /* 投影加深：先把偏移的底图整体压暗再叠加 */
  g.filter = 'brightness(0.25) saturate(1.4)';
  g.drawImage(off, 10, 12, W, H);
  g.filter = 'none';
  g.restore();
  g.imageSmoothingEnabled = true;
  g.drawImage(off, 0, 0, W, H);

  /* 等高线：单遍多级扫描，按级别合批绘制。 */
  if (env.onProgress) env.onProgress(36, '正在勾绘等高线…');
  drawContours(g, E, GW, GH, CW, CH, SEA, 1, visualStyle);

  /* 悬崖晕滃线：陡坡短笔触（老地图质感） */
  g.strokeStyle = 'rgba(70,56,40,.26)'; g.lineWidth = 1;
    for (let hy = 2; hy < GH - 2; hy += HSTEP) {
    for (let hx = 2; hx < GW - 2; hx += HSTEP) {
      const hi = hy * GW + hx;
      if (E[hi] < 0.55 || E[hi] > 0.95) continue;
      const gx2 = E[hi + 1] - E[hi - 1], gy2 = E[hi + GW] - E[hi - GW];
      const gm2 = Math.hypot(gx2, gy2);
      if (gm2 < 0.06) continue;
      const hpx = hx * CW + CW / 2, hpy = hy * CH + CH / 2;
      const hux = gx2 / gm2, huy = gy2 / gm2;
      const hlen = Math.min(gm2 * 36, 6.5);
      g.beginPath();
      g.moveTo(hpx - huy * 2.2, hpy + hux * 2.2);
      g.lineTo(hpx - huy * 2.2 - hux * hlen, hpy + hux * 2.2 - huy * hlen);
      g.stroke();
    }
  }

  /* ---------- 河流系统（主干+分支，盆地穿越=更长河道与内陆湖连通） ---------- */
  if (env.onProgress) env.onProgress(45, '正在疏浚河流水系…');
  function traceRiver(sx, sy) {
    let x = sx, y = sy;
    const pts = [[x * CW + CW / 2, y * CH + CH / 2]];
    const gridPts = [[x, y]];
    const visited = {};
    visited[y * GW + x] = 1;
    let outlet = false;
    let level = E[y * GW + x];
    for (let step = 0; step < 1600; step++) {
      /* 选最低的未访问邻居（允许短暂上坡=水位抬升，穿越小盆地） */
      let best = -1, be = 1e9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx;
        if (visited[ni]) continue;
        const e2 = E[ni];
        if (e2 < be) { be = e2; best = ni; }
      }
      if (best < 0) break;
      if (be > level) {
        if (be - level > 0.045) break; /* 鞍部过高：止于此（内陆湖） */
        level = be + 0.004;            /* 水位缓慢抬升：填满盆地后翻越鞍部 */
      } else level = be;
      visited[best] = 1;
      x = best % GW; y = (best / GW) | 0;
      gridPts.push([x, y]);
      const jx = (rand() - 0.5) * 1.4, jy = (rand() - 0.5) * 1.4;
      pts.push([x * CW + CW / 2 + jx, y * CH + CH / 2 + jy]);
      if (E[best] < SEA && ocean[best]) { outlet = true; break; }
    }
    pts.grid = gridPts; pts.outlet = outlet;
    return pts;
  }
  function drawRiverPath(pts, baseW, col) {
    if (pts.length < 6) return;
    const CHUNK = 12;
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (let s2 = 0; s2 < pts.length - 1; s2 += CHUNK) {
      const seg = pts.slice(s2, Math.min(s2 + CHUNK + 1, pts.length));
      if (seg.length < 2) continue;
      const prog = (s2 + seg.length) / pts.length;
      g.lineWidth = baseW * (0.3 + prog * 0.7) + 2.4;
      g.strokeStyle = 'rgba(150,206,240,.45)'; /* 河岸浅色描边：让河道在任何地形上都醒目 */
      g.beginPath();
      g.moveTo(seg[0][0], seg[0][1]);
      for (let i = 1; i < seg.length - 1; i++) {
        const mx = (seg[i][0] + seg[i + 1][0]) / 2, my = (seg[i][1] + seg[i + 1][1]) / 2;
        g.quadraticCurveTo(seg[i][0], seg[i][1], mx, my);
      }
      const lastP = seg[seg.length - 1];
      g.lineTo(lastP[0], lastP[1]);
      g.stroke();
      g.lineWidth = baseW * (0.3 + prog * 0.7);
      g.strokeStyle = col;
      g.beginPath();
      g.moveTo(seg[0][0], seg[0][1]);
      for (let i = 1; i < seg.length - 1; i++) {
        g.quadraticCurveTo(seg[i][0], seg[i][1], (seg[i][0] + seg[i + 1][0]) / 2, (seg[i][1] + seg[i + 1][1]) / 2);
      }
      g.lineTo(lastP[0], lastP[1]);
      g.stroke();
    }
  }
  const peaks = [];
  for (let i = 0; i < GW * GH; i++) if (E[i] > 0.8) peaks.push(i);
  const riverSources = [];
  let longestRiver = null;
  let riverDiag = { sources: riverSources.length, pts: 0, drawn: 0, outlets: 0, branches: 0 };
  riverSources.splice(0, riverSources.length);
  /* 只接纳确实能走出一段距离的源头，且每次接纳后再次检查间距。 */
  const sourcePool = [];
  for (let i = 0; i < GW * GH; i++) if (E[i] >= .64) sourcePool.push(i);
  sourcePool.sort(function (a, b) { return E[b] - E[a]; });
  sourcePool.forEach(function (i) {
    if (riverSources.length >= 9) return;
    const x = i % GW, y = (i / GW) | 0;
    if (x < 3 || y < 3 || x > GW - 4 || y > GH - 4) return;
    if (riverSources.some(function (u) { return Math.hypot(u[0] - x, u[1] - y) < 72; })) return;
    const probe = traceRiver(x, y);
    if (probe.length >= 18) riverSources.push([x, y]);
  });
  riverDiag.sources = riverSources.length;
  const riverPolylines = [];   /* 全部河道折线（供道路桥梁检测） */
  let waterfallCount = 0;
  riverSources.forEach(function (src, i) {
    const pts = traceRiver(src[0], src[1]);
    if (!longestRiver || pts.length > longestRiver.length) longestRiver = pts;
    riverDiag.pts += pts.length;
    if (pts.length >= 6) { riverDiag.drawn++; riverPolylines.push(pts); }
    if (pts.outlet) riverDiag.outlets++;
    drawRiverPath(pts, 5.2, visualStyle === 'nautical' ? 'rgba(35,111,154,.98)' : 'rgba(45,111,174,.96)');
    /* 分支：从主流前段向侧方偏移另起一条小河，汇入下游或海洋 */
    if (pts.length > 36) {
      const branchStart = pts[Math.floor(pts.length * 0.22)];
      const midP = pts[Math.floor(pts.length * 0.6)];
      const side = rand() < 0.5 ? -1 : 1;
      const ang = Math.atan2(midP[1] - branchStart[1], midP[0] - branchStart[0]) + side * Math.PI / 2;
      const bsx = Math.min(GW - 2, Math.max(1, Math.round(branchStart[0] / CW + Math.cos(ang) * 4)));
      const bsy = Math.min(GH - 2, Math.max(1, Math.round(branchStart[1] / CH + Math.sin(ang) * 4)));
      if (E[bsy * GW + bsx] > SEA) {
        const bpts = traceRiver(bsx, bsy);
        drawRiverPath(bpts, 2.4, 'rgba(56,124,192,.78)');
        if (bpts.length >= 6) { riverPolylines.push(bpts); riverDiag.branches++; }
      }
    }
    /* 入海口三角洲：终点落在海洋时画分叉水道 + 河口泡沫 */
    if (pts.length > 24) {
      const endP = pts[pts.length - 1], prevP = pts[Math.max(0, pts.length - 6)];
      const ex = Math.min(GW - 1, Math.max(0, Math.round(endP[0] / CW - 0.5)));
      const ey = Math.min(GH - 1, Math.max(0, Math.round(endP[1] / CH - 0.5)));
      const exi = ey * GW + ex;
      if (pts.outlet) {
        const ang = Math.atan2(endP[1] - prevP[1], endP[0] - prevP[0]);
        g.save(); g.lineCap = 'round';
        [-0.55, 0.55].forEach(function (off) {
          g.strokeStyle = 'rgba(74,142,200,.6)'; g.lineWidth = 1.4;
          g.beginPath(); g.moveTo(endP[0], endP[1]);
          g.lineTo(endP[0] + Math.cos(ang + off) * 26, endP[1] + Math.sin(ang + off) * 26);
          g.stroke();
        });
        g.fillStyle = 'rgba(255,255,255,.5)';
        g.beginPath();
        g.ellipse(endP[0] + Math.cos(ang) * 8, endP[1] + Math.sin(ang) * 8, 9, 4.5, ang, 0, 7);
        g.fill();
        g.restore();
      }
      /* 瀑布：河道高程骤降处画白练 + 底部水雾（每图最多 2 处） */
      if (waterfallCount < 2 && pts.length > 20) {
        for (let wi = 6; wi < pts.length - 2 && waterfallCount < 2; wi += 4) {
          const a = pts[wi], b = pts[wi + 1];
          const ax = Math.min(GW - 1, Math.max(0, Math.round(a[0] / CW - 0.5)));
          const ay = Math.min(GH - 1, Math.max(0, Math.round(a[1] / CH - 0.5)));
          const bx = Math.min(GW - 1, Math.max(0, Math.round(b[0] / CW - 0.5)));
          const by = Math.min(GH - 1, Math.max(0, Math.round(b[1] / CH - 0.5)));
          if (E[ay * GW + ax] - E[by * GW + bx] > 0.085 && E[ay * GW + ax] > 0.6) {
            const wang = Math.atan2(b[1] - a[1], b[0] - a[0]);
            g.save();
            g.translate(b[0], b[1]);
            g.rotate(wang + Math.PI / 2);
            g.strokeStyle = 'rgba(235,250,255,.95)'; g.lineWidth = 2.2; g.lineCap = 'round';
            for (let li = -1; li <= 1; li++) {
              g.beginPath(); g.moveTo(li * 3.2, -7); g.lineTo(li * 3.4, 5); g.stroke();
            }
            g.fillStyle = 'rgba(255,255,255,.55)';
            g.beginPath(); g.ellipse(0, 7, 7.5, 3, 0, 0, 7); g.fill();
            g.restore();
            waterfallCount++;
          }
        }
      }
    }
  });

  /* 河流只绘制水体本身；河名由可编辑标签层承载，避免底图文字残留。 */
  /* 河谷湿润带：河道两侧 2 格湿度提升，河岸自动长出植被 */
  riverPolylines.forEach(function (rp) {
    for (let ri = 0; ri < rp.length; ri += 2) {
      const gx = Math.round(rp[ri][0] / CW - 0.5), gy = Math.round(rp[ri][1] / CH - 0.5);
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const ni = ny * GW + nx;
        if (E[ni] >= SEA) M[ni] = Math.min(0.88, M[ni] + 0.3);
      }
    }
  });

  /* ---------- 山脉脊线（沿高程线连成链） ---------- */
  if (env.onProgress) env.onProgress(55, '正在勾勒山脉脊线…');
  function mountGlyph(px, py, s, snow) {
    g.save();
    g.fillStyle = visualStyle === 'nautical' ? 'rgba(52,78,88,.5)' : 'rgba(88,76,62,.38)';
    g.strokeStyle = visualStyle === 'paper' ? 'rgba(71,91,79,.58)' : 'rgba(62,50,38,.55)';
    g.lineWidth = Math.max(.8, s * .07);
    for (let r = .28; r <= 1; r += .22) {
      g.beginPath(); g.ellipse(px, py + s * .18, s * r, s * r * .58, 0, Math.PI, Math.PI * 2); g.stroke();
    }
    g.beginPath(); g.moveTo(px - s, py + s * .5); g.quadraticCurveTo(px - s * .35, py - s * .75, px, py - s * .15); g.quadraticCurveTo(px + s * .38, py - s * .7, px + s, py + s * .5); g.closePath(); g.fill();
    if (snow) { g.strokeStyle = 'rgba(246,247,242,.84)'; g.lineWidth = Math.max(1, s * .11); g.beginPath(); g.moveTo(px - s * .35, py - s * .08); g.quadraticCurveTo(px, py - s * .46, px + s * .34, py - s * .08); g.stroke(); }
    g.restore();
  }
  const mocc = new Uint8Array(GW * GH);
  const RC = Math.ceil(28 / CW);
  const drawnRidge = [];
  /* 按高程从高到低排序 → 脊线链效果 */
  const mountainCells = [];
  for (let i = 0; i < GW * GH; i++) { if (E[i] >= 0.85) mountainCells.push({ i: i, e: E[i] }); }
  mountainCells.sort(function (a, b2) { return b2.e - a.e; });
  for (let mi = 0; mi < mountainCells.length; mi++) {
    const mc = mountainCells[mi];
    const x = mc.i % GW, y = (mc.i / GW) | 0;
    let clash = false;
    for (let dy = -RC; dy <= RC && !clash; dy++) {
      for (let dx = -RC; dx <= RC; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        if (mocc[ny * GW + nx]) { clash = true; break; }
      }
    }
    if (clash) continue;
    mocc[mc.i] = 1;
    const px = x * CW + CW / 2, py = y * CH + CH / 2;
    /* 相邻高山间画脊线连接 */
    const near = drawnRidge.map(function (p2) { return { point: p2, distance: Math.hypot(p2[0] - px, p2[1] - py) }; })
      .filter(function (p2) { return p2.distance < 92; }).sort(function (a, b) { return a.distance - b.distance; });
    if (near.length) {
      const prev = near[0].point;
      const prevX = prev[0], prevY = prev[1];
      g.strokeStyle = 'rgba(80,68,56,.35)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(prevX, prevY); g.lineTo(px, py); g.stroke();
    }
    drawnRidge.push([px, py]);
    mountGlyph(px, py, 6 + mc.e * 8, mc.e > 0.93);
  }

  /* ---------- 火山：全图最高峰处（约 1/3 概率出现） ---------- */
  (function () {
    if (rand() > 0.34) return;
    let best = -1, bi = -1;
    for (let i = 0; i < GW * GH; i++) {
      if (E[i] > best) { best = E[i]; bi = i; }
    }
    if (bi < 0 || best < 0.88) return;
    const vx = (bi % GW) * CW + CW / 2, vy = ((bi / GW) | 0) * CH + CH / 2;
    /* 灰黑锥体 */
    g.save();
    g.fillStyle = visualStyle === 'nautical' ? 'rgba(48,76,88,.72)' : 'rgba(76,62,49,.68)';
    g.strokeStyle = visualStyle === 'paper' ? '#53645c' : '#594936'; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(vx, vy + 1, 30, 18, 0, 0, 7); g.fill(); g.stroke();
    g.beginPath(); g.ellipse(vx, vy - 3, 21, 12, 0, 0, 7); g.stroke();
    g.beginPath(); g.ellipse(vx, vy - 7, 12, 6, 0, 0, 7); g.stroke();
    /* 火山口：暗红熔岩 */
    g.fillStyle = '#c2402a';
    g.beginPath(); g.ellipse(vx - 1, vy - 19, 7, 3, -0.08, 0, 7); g.fill();
    g.fillStyle = '#e86a3a';
    g.beginPath(); g.ellipse(vx - 1, vy - 19, 4, 1.8, -0.08, 0, 7); g.fill();
    /* 烟柱：三团灰圈向上 */
    g.fillStyle = 'rgba(150,150,150,.5)';
    g.beginPath(); g.arc(vx - 2, vy - 28, 4.5, 0, 7); g.fill();
    g.fillStyle = 'rgba(160,160,160,.4)';
    g.beginPath(); g.arc(vx - 6, vy - 36, 5.5, 0, 7); g.fill();
    g.fillStyle = 'rgba(170,170,170,.3)';
    g.beginPath(); g.arc(vx - 2, vy - 45, 6.5, 0, 7); g.fill();
    g.restore();
  })();

  /* ---------- 森林簇 / 沙丘 ---------- */
  for (let i = 0; i < GW * GH; i += GSTEP) {
    const e = E[i], m = M[i];
    if (e < 0.53 || e > 0.8) continue;
    const x = i % GW, y = (i / GW) | 0;
    const px = x * CW + CW / 2, py = y * CH + CH / 2;
    if (m >= 0.52 && rand() < 0.35) {
      /* 树+影子；按纬度分生物群系：极地针叶暗蓝绿、赤道深翠、温带混交 */
      g.fillStyle = 'rgba(30,60,40,.2)';
      g.beginPath(); g.ellipse(px + 2, py + 3, 4, 1.5, 0, 0, 7); g.fill();
      const vLat = y / (GH - 1);
      let green;
      if (vLat < 0.2 || vLat > 0.8) green = 'rgba(56,104,100,.92)';
      else if (vLat > 0.38 && vLat < 0.62) green = 'rgba(36,94,52,.92)';
      else green = rand() < 0.5 ? 'rgba(44,100,58,.9)' : 'rgba(56,120,70,.9)';
      g.fillStyle = green;
      g.beginPath(); g.arc(px, py, 2.6, 0, 7); g.fill();
      g.fillStyle = mixWhite(green, 0.2);
      g.beginPath(); g.arc(px - 1, py - 1.5, 1.4, 0, 7); g.fill();
    } else if (m < 0.36 && rand() < 0.28) {
      /* 沙丘场：2-3 道平行弧线成组 */
      g.strokeStyle = 'rgba(184,156,100,.85)'; g.lineWidth = 1.2;
      const dn = 2 + (rand() < 0.5 ? 1 : 0);
      for (let di = 0; di < dn; di++) {
        g.beginPath();
        g.arc(px - di * 3, py - di * 2.4, 4.6, Math.PI * 1.08, Math.PI * 1.92);
        g.stroke();
      }
    } else if (e < 0.562 && m > 0.62 && rand() < 0.3) {
      /* 沼泽湿地：水洼横线 + 草丛 */
      g.strokeStyle = 'rgba(84,148,176,.6)'; g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(px - 4, py); g.lineTo(px + 4, py); g.stroke();
      if (rand() < 0.6) { g.beginPath(); g.moveTo(px - 2, py + 2.6); g.lineTo(px + 3, py + 2.6); g.stroke(); }
      g.strokeStyle = 'rgba(66,104,58,.75)'; g.lineWidth = 1;
      for (let gi = 0; gi < 3; gi++) {
        const gx3 = px - 3 + gi * 3;
        g.beginPath(); g.moveTo(gx3, py + 3.4); g.lineTo(gx3 + 1.4, py - 1.4); g.stroke();
      }
    } else if (m >= 0.42 && m <= 0.56 && rand() < 0.12) {
      /* 草原草簇：三短茎 + 顶穗 */
      g.strokeStyle = 'rgba(120,130,74,.65)'; g.lineWidth = 1;
      for (let gi = 0; gi < 3; gi++) {
        const gx4 = px - 2.5 + gi * 2.5;
        g.beginPath(); g.moveTo(gx4, py + 2); g.lineTo(gx4 + (gi - 1) * 1.2, py - 2.5); g.stroke();
      }
    }
  }

  /* ---------- 盆地识别：比周边明显低洼的内陆区域（局部洼地评分） ---------- */
  (function () {
    const cands = [];
    for (let y = 12; y < GH - 12; y += HSTEP) {
      for (let x = 12; x < GW - 12; x += HSTEP) {
        const i = y * GW + x;
        if (E[i] < SEA + 0.02 || E[i] > 0.68 || ocean[i] || lakeComp[i] >= 0) continue;
        let sum = 0, n = 0;
        for (let dy = -7; dy <= 7; dy += 2) {
          for (let dx = -7; dx <= 7; dx += 2) {
            sum += E[(y + dy) * GW + (x + dx)];
            n++;
          }
        }
        const dip = sum / n - E[i];
        if (dip > 0.03) cands.push({ x: x, y: y, dip: dip });
      }
    }
    cands.sort(function (a, b) { return b.dip - a.dip; });
    const chosen = [];
    for (let ci = 0; ci < cands.length && chosen.length < 2; ci++) {
      const c = cands[ci];
      if (chosen.some(function (o) { return Math.hypot(o.x - c.x, o.y - c.y) < 90; })) continue;
      chosen.push(c);
      /* 盆地中心加入避让点：用户标记与城镇都不压标注 */
      decorTowns.push({ x: c.x * CW + CW / 2, y: c.y * CH + CH / 2, r: 105 });
    }
    riverDiag.basins = chosen.length;
    chosen.forEach(function (c) {
      const px = c.x * CW + CW / 2, py = c.y * CH + CH / 2;
      const rr = 60 + c.dip * 900;
      if (!(rr > 20)) return;
      g.save();
      const grad = g.createRadialGradient(px, py + rr * 0.18, rr * 0.1, px, py, rr);
      grad.addColorStop(0, 'rgba(96,78,52,.15)');
      grad.addColorStop(1, 'rgba(96,78,52,0)');
      g.fillStyle = grad;
      g.beginPath(); g.ellipse(px, py, rr, rr * 0.62, 0, 0, 7); g.fill();
      g.strokeStyle = 'rgba(120,96,64,.55)'; g.lineWidth = 2; g.setLineDash([9, 7]);
      g.beginPath(); g.ellipse(px, py, rr, rr * 0.62, 0, 0, 7); g.stroke();
      g.restore();
    });
  })();

  /* ---------- 自动城镇（装饰性，6 种类型，避开用户标记） ---------- */
  if (env.onProgress) env.onProgress(66, '正在规划城镇聚落…');
  (function () {
    /* 英文界面：装饰性地名换成英文 */
    const TNAMES = (env.lang && env.lang !== 'zh') ? {
      riverTown: ['Willowbrook', 'Stonebridge', 'Clearwater', 'Ferryton'],
      farm: ['Wheatfield Farm', 'Southacre', 'Harvest Hollow', 'Westhill'],
      fishing: ['Seawatch', 'Whitesand Cove', 'Reefside', 'Anchorstead'],
      mining: ['Blackrock', 'Anvilton', 'Stoneridge', "Miner's Camp"],
      temple: ['Pinewood Shrine', 'Moonspring Temple', 'Old Abbey', 'Hilltop Shrine'],
      fort: ['Eaglehold', 'Windwatch', 'Blackstone Keep', 'Bordermark']
    } : {
      riverTown: ['柳溪镇', '石桥集', '清河埠', '渡口镇'],
      farm: ['麦香农庄', '南亩村', '禾丰庄', '西坡村'],
      fishing: ['观海渔村', '白沙渔村', '礁石湾村', '停泊村'],
      mining: ['黑岩矿镇', '铁砧镇', '石脊矿村', '矿工营地'],
      temple: ['松风寺', '月泉观', '古刹', '山神祠'],
      fort: ['鹰堡', '戍风堡', '黑石要塞', '界碑堡']
    };
    const KINDS = ['riverTown', 'farm', 'fishing', 'mining', 'temple', 'fort'];
    const townPts = decorTowns;
    function nearUser(x, y) {
      for (let k = 0; k < townPts.length; k++) {
        if (Math.hypot(townPts[k].x - x, townPts[k].y - y) < (townPts[k].r || 82)) return true;
      }
      return false;
    }
    function terrainFit(kind, i) {
      const e = E[i], m = M[i];
      const x = i % GW, y = (i / GW) | 0;
      switch (kind) {
        case 'riverTown': return (e > SEA + 0.02 && e < SEA + 0.12 && m > 0.55) ? 1 : 0;
        case 'farm': {
          if (e < SEA + 0.01 || e > SEA + 0.10 || m < 0.4 || m > 0.58) return 0;
          const r2 = x + 1 < GW ? E[i + 1] : e, d2 = y + 1 < GH ? E[i + GW] : e;
          return (Math.abs(r2 - e) < 0.02 && Math.abs(d2 - e) < 0.02) ? 1 : 0;
        }
        case 'fishing': {
          if (e < SEA || e > SEA + 0.03) return 0;
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
            if (ocean[ny * GW + nx]) return 1;
          }
          return 0;
        }
        case 'mining': return (e > 0.68 && e < 0.8) ? 1 : 0;
        case 'temple': return (e > 0.62 && e < 0.72) ? 1 : 0;
        case 'fort': return (e > 0.72 && e < 0.8) ? 1 : 0;
      }
      return 0;
    }
    /* 小型建筑 glyph（约 marker 的 0.7 倍） */
    function drawTown(kind, px, py) {
      g.save();
      g.fillStyle = 'rgba(30,40,30,.18)';
      g.beginPath(); g.ellipse(px + 1.5, py + 5.5, 11, 3.2, 0, 0, 7); g.fill();
      const house = function (hx, hy, w, h, c, roof) {
        g.fillStyle = c; g.fillRect(hx - w / 2, hy - h, w, h);
        g.fillStyle = roof;
        g.beginPath(); g.moveTo(hx - w / 2 - 2, hy - h); g.lineTo(hx, hy - h - w * 0.55); g.lineTo(hx + w / 2 + 2, hy - h); g.closePath(); g.fill();
        g.fillStyle = 'rgba(40,30,20,.8)'; g.fillRect(hx - 1.6, hy - h * 0.62, 3.2, h * 0.62);
      };
      if (kind === 'riverTown') {
        house(px - 6, py, 9, 7.5, '#b08a5e', '#7a5a38');
        house(px + 6, py + 1, 8, 6.5, '#a3825a', '#6e5234');
        g.strokeStyle = 'rgba(84,148,176,.75)'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(px - 11, py + 4.5); g.lineTo(px + 11, py + 4.5); g.stroke();
      } else if (kind === 'farm') {
        house(px - 4, py - 1, 9, 7, '#b8946a', '#8a6640');
        g.strokeStyle = 'rgba(122,96,60,.7)'; g.lineWidth = 1;
        for (let fi = 0; fi < 3; fi++) {
          g.beginPath(); g.moveTo(px + 3, py - 3 + fi * 3); g.lineTo(px + 12, py - 3 + fi * 3); g.stroke();
        }
        g.strokeStyle = 'rgba(110,86,52,.8)';
        g.strokeRect(px + 2.5, py - 5.5, 10, 9.5);
      } else if (kind === 'fishing') {
        house(px - 4, py, 8, 6.5, '#a89070', '#6a5a44');
        /* 小渔船 */
        g.fillStyle = '#7a5a3a';
        g.beginPath(); g.moveTo(px + 3, py - 4); g.lineTo(px + 13, py - 4); g.lineTo(px + 10, py - 0.5); g.lineTo(px + 6, py - 0.5); g.closePath(); g.fill();
        g.strokeStyle = '#5a4430'; g.lineWidth = 1.1;
        g.beginPath(); g.moveTo(px + 8, py - 4.5); g.lineTo(px + 8, py - 10); g.stroke();
      } else if (kind === 'mining') {
        house(px - 6, py + 1, 8, 6.5, '#8f7a62', '#5a4a3a');
        /* 矿洞：黑拱门 + 支架 */
        g.fillStyle = '#3a322a';
        g.beginPath(); g.moveTo(px + 3, py); g.lineTo(px + 3, py - 6); g.arc(px + 7.5, py - 6, 4.5, Math.PI, 0); g.lineTo(px + 12, py); g.closePath(); g.fill();
        g.strokeStyle = '#6a563e'; g.lineWidth = 1.6;
        g.beginPath(); g.moveTo(px + 3, py - 1); g.lineTo(px + 12, py - 1); g.stroke();
      } else if (kind === 'temple') {
        /* 双层飞檐 */
        g.fillStyle = '#8a5a4a';
        g.fillRect(px - 5, py - 8, 10, 8);
        g.fillStyle = '#6e4438';
        g.beginPath(); g.moveTo(px - 9, py - 8); g.lineTo(px, py - 14); g.lineTo(px + 9, py - 8); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(px - 11, py - 13); g.lineTo(px, py - 19); g.lineTo(px + 11, py - 13); g.closePath(); g.fill();
        g.fillStyle = '#d8c8a8'; g.fillRect(px - 1.4, py - 5.5, 2.8, 5.5);
      } else if (kind === 'fort') {
        g.fillStyle = '#8a8276';
        g.fillRect(px - 9, py - 6, 18, 6);
        g.fillRect(px - 11, py - 12, 5.5, 12);
        g.fillRect(px + 5.5, py - 12, 5.5, 12);
        g.fillStyle = '#6e685e';
        g.fillRect(px - 2, py - 4, 4, 4);
        g.strokeStyle = '#4a4438'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(px, py - 12); g.lineTo(px, py - 17); g.stroke();
        g.fillStyle = '#b8543f';
        g.beginPath(); g.moveTo(px, py - 17); g.lineTo(px + 6, py - 15.5); g.lineTo(px, py - 14); g.closePath(); g.fill();
      }
      g.restore();
    }
    KINDS.forEach(function (kind) {
      let placedN = 0, tries = 0;
      const want = kind === 'farm' || kind === 'riverTown' ? 2 : 1;
      while (placedN < want && tries < 90) {
        tries++;
        const i = Math.floor(rand() * E.length);
        if (!terrainFit(kind, i)) continue;
        const px = (i % GW) * CW + CW / 2, py = ((i / GW) | 0) * CH + CH / 2;
        if (px < 120 || px > W - 120 || py < 110 || py > H - 90) continue;
        if (nearUser(px, py)) continue;
        drawTown(kind, px, py);
        townPts.push({ x: px, y: py });
        placedN++;
      }
    });
  })();

  /* ---------- 特殊地貌：沙漠绿洲 / 近海礁石 ---------- */
  (function () {
    /* 绿洲：干旱区找 2 处相互远离的点，画水塘 + 棕榈 */
    const oases = [];
    for (let oi = 0; oi < 90 && oases.length < 2; oi++) {
      const i = Math.floor(rand() * E.length);
      const e = E[i], m = M[i];
      if (e < 0.53 || e > 0.7 || m > 0.3) continue;
      const x = i % GW, y = (i / GW) | 0;
      const px = x * CW + CW / 2, py = y * CH + CH / 2;
      if (px < 130 || px > W - 130 || py < 110 || py > H - 90) continue;
      if (oases.some(function (o) { return Math.hypot(o[0] - px, o[1] - py) < 260; })) continue;
      oases.push([px, py]);
    }
    oases.forEach(function (o) {
      /* 水塘 */
      g.save();
      g.fillStyle = 'rgba(72,150,200,.9)';
      g.beginPath(); g.ellipse(o[0], o[1], 9, 6, rand() * 0.8, 0, 7); g.fill();
      g.strokeStyle = 'rgba(230,220,190,.7)'; g.lineWidth = 1.6;
      g.beginPath(); g.ellipse(o[0], o[1], 9, 6, 0, 0, 7); g.stroke();
      g.restore();
      /* 3 棵棕榈 */
      for (let pi = 0; pi < 3; pi++) {
        const px2 = o[0] + [-14, 13, 2][pi], py2 = o[1] + [-8, -6, 11][pi];
        g.strokeStyle = '#7a5a38'; g.lineWidth = 1.8; g.lineCap = 'round';
        g.beginPath(); g.moveTo(px2, py2 + 4); g.quadraticCurveTo(px2 + 1.5, py2 - 2, px2 + 3, py2 - 7); g.stroke();
        g.strokeStyle = '#3f7a44'; g.lineWidth = 1.4;
        for (let li = 0; li < 5; li++) {
          const la = -Math.PI / 2 + (li - 2) * 0.55;
          g.beginPath(); g.moveTo(px2 + 3, py2 - 7);
          g.quadraticCurveTo(px2 + 3 + Math.cos(la) * 5, py2 - 7 + Math.sin(la) * 5 - 1.5, px2 + 3 + Math.cos(la) * 8, py2 - 7 + Math.sin(la) * 8 + 1.5);
          g.stroke();
        }
      }
    });
    /* 礁石：近海浅水 3 组 × 形记号 */
    let reefN = 0, guard = 0;
    while (reefN < 3 && guard < 400) {
      guard++;
      const i = Math.floor(rand() * E.length);
      const e = E[i];
      if (e < 0.45 || e > 0.494) continue;
      const x = i % GW, y = (i / GW) | 0;
      const px = x * CW + CW / 2, py = y * CH + CH / 2;
      if (px < 90 || px > W - 90 || py < 80 || py > H - 70) continue;
      /* 避开城镇/盆地标注区 */
      if (decorTowns.some(function (t) { return Math.hypot(t.x - px, t.y - py) < 100; })) continue;
      g.save();
      g.strokeStyle = 'rgba(92,74,54,.8)'; g.lineWidth = 1.6; g.lineCap = 'round';
      for (let ri = 0; ri < 3; ri++) {
        const rx = px + [-6, 7, 0][ri], ry = py + [-4, 3, 6][ri];
        g.beginPath(); g.moveTo(rx - 3, ry - 3); g.lineTo(rx + 3, ry + 3); g.stroke();
        g.beginPath(); g.moveTo(rx + 3, ry - 3); g.lineTo(rx - 3, ry + 3); g.stroke();
      }
      g.restore();
      reefN++;
    }
  })();

  /* ---------- 海岸泡沫 ---------- */
  g.save();
  g.globalAlpha = 0.3; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
  for (let i = 0; i < GW * GH; i += HSTEP) {
    if (E[i] >= SEA || E[i] < 0.45 || !ocean[i]) continue;
    const x = i % GW, y = (i / GW) | 0;
    if (x + 1 < GW && E[i + 1] >= SEA && x % 4 < 2) {
      g.beginPath(); g.arc(x * CW + CW / 2, y * CH + CH / 2, 2, 0, 7); g.stroke();
    }
  }
  g.restore();

  /* ---------- 经纬网（极淡） ---------- */
  g.strokeStyle = 'rgba(60,60,80,.05)'; g.lineWidth = 1;
  for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(W * i / 8, 0); g.lineTo(W * i / 8, H); g.stroke(); }
  for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, H * i / 5); g.lineTo(W, H * i / 5); g.stroke(); }

  /* ---------- 深海质感点（仅深渊区撒浅色细点） ---------- */
  (function () {
    g.save();
    g.fillStyle = '#d8ecf8'; g.globalAlpha = 0.07;
    let placed2 = 0, guard = 0;
    while (placed2 < 1100 && guard < 9000) {
      guard++;
      const x = rand() * W, y = rand() * H;
      const gx = Math.min(GW - 1, Math.max(0, Math.round(x / CW - 0.5)));
      const gy = Math.min(GH - 1, Math.max(0, Math.round(y / CH - 0.5)));
      if (E[gy * GW + gx] > 0.34) continue;
      g.beginPath(); g.arc(x, y, 1.4 + rand() * 1.6, 0, 7); g.fill();
      placed2++;
    }
    g.restore();
  })();

  /* ---------- 海洋注记（名称不烘焙进底图） ---------- */
  const dist = new Int16Array(GW * GH).fill(-1);
  const bq = [];
  for (let i = 0; i < GW * GH; i++) if (E[i] < SEA && ocean[i]) { dist[i] = 0; bq.push(i); }
  for (let qi = 0; qi < bq.length; qi++) {
    const i = bq[qi];
    const x = i % GW, y = (i / GW) | 0;
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
      const nx = x + d[0], ny = y + d[1];
      if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) return;
      const ni = ny * GW + nx;
      if (E[ni] < SEA && dist[ni] < 0) { dist[ni] = dist[i] + 1; bq.push(ni); }
    });
  }
  /* 河流、山脉、湖泊与海洋名称均由地图标签层管理，不写入栅格底图。 */

  /* ---------- 地点标记 ---------- */
  if (env.onProgress) env.onProgress(78, '正在放置地点标记…');
  function kindOf(name) {
    if (/城|镇|村|庄|驿|铺|店|坊|都|王城/.test(name)) return /镇|村|庄|驿/.test(name) ? 'town' : 'city';
    if (/山|峰|岭|崖|高原/.test(name)) return 'mount';
    if (/港|湾|海|湖|河|渡|礁/.test(name)) return 'water';
    if (/林|森|木/.test(name)) return 'forest';
    if (/漠|沙/.test(name)) return 'desert';
    if (/洞|窟|穴/.test(name)) return 'cave';
    if (/沼|泽|湿地/.test(name)) return 'marsh';
    if (/废|遗迹|古城/.test(name)) return 'ruin';
    if (/塔|楼|台/.test(name)) return 'tower';
    if (/村|庄|驿|铺|店|坊/.test(name)) return 'town';
    return 'city';
  }
  const ICON = { mount: '⛰️', water: '⚓', forest: '🌲', desert: '🏜️', cave: '🕳️', marsh: '🌾', ruin: '🏚️', city: '🏰', tower: '🗼', town: '🏠' };
  const COLOR = { mount: '#8a7f76', water: '#3f8fbf', forest: '#3f7d4f', desert: '#c9a86a', cave: '#6b6470', marsh: '#6f8f5f', ruin: '#9a6b4f', city: '#c98f3f', tower: '#8f7fb8', town: '#a3825a' };
  function terrainFit(i, kind) {
    const e = E[i], m = M[i];
    switch (kind) {
      case 'mount': return e > 0.8 ? 1 : e > 0.7 ? 0.4 : 0;
      case 'water': return (e > 0.46 && e < 0.56) ? 1 : 0;
      case 'forest': return (e > 0.55 && e < 0.75 && m >= 0.5) ? 1 : (e > 0.55 && e < 0.78 ? 0.35 : 0);
      case 'desert': return (e > 0.53 && e < 0.7 && m < 0.36) ? 1 : 0;
      case 'marsh': return (e > 0.5 && e < 0.58 && m > 0.55) ? 1 : 0;
      case 'cave': return e > 0.68 ? 0.8 : 0;
      case 'ruin': return e > 0.55 && e < 0.75 ? 0.8 : 0;
      case 'tower': return (e > 0.58 && e < 0.88) ? 1 : (e > 0.54 ? 0.4 : 0);
      case 'town': return (e > 0.51 && e < 0.66) ? 1 : (e > 0.5 ? 0.4 : 0);
      default: return (e > 0.55 && e < 0.78) ? 1 : (e > 0.53 ? 0.5 : 0);
    }
  }
  /* ---------- 城区地物：让城镇在底图上"真实存在"（而非只有图标） ---------- */
  function urbanHouse(hx, hy, w, h, c, roof, rot) {
    g.save();
    g.translate(hx, hy);
    if (rot) g.rotate(rot);
    g.fillStyle = 'rgba(40,32,24,.25)';
    g.fillRect(-w / 2 + 1.5, -h / 2 + 2, w, h);
    g.fillStyle = c;
    g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = roof;
    g.beginPath(); g.moveTo(-w / 2 - 1.5, -h / 2); g.lineTo(0, -h / 2 - w * 0.5); g.lineTo(w / 2 + 1.5, -h / 2); g.closePath(); g.fill();
    g.fillStyle = 'rgba(40,30,20,.85)';
    g.fillRect(-1.4, h / 2 - h * 0.5, 2.8, h * 0.5);
    g.restore();
  }
  function drawUrban(kind, px, py, loc) {
    const nm = String(loc.name || '');
    if (kind === 'city' || kind === 'ruin') {
      const capital = /都|王城|皇/.test(nm);
      const wallC = kind === 'ruin' ? 'rgba(140,110,84,.7)' : '#8a7050';
      const R = capital ? 46 : 30;
      const nH = capital ? 10 : 6;
      if (kind === 'ruin') {
        /* 残墙断壁：三段断弧 + 两间破屋 */
        g.save();
        g.strokeStyle = wallC; g.lineWidth = 2.5; g.lineCap = 'round';
        [[-0.9, -0.3], [0.2, 1.1], [2.2, 2.8]].forEach(function (seg) {
          g.beginPath(); g.arc(px, py, R * 0.7, seg[0], seg[1]); g.stroke();
        });
        g.restore();
        urbanHouse(px - 12, py + 8, 10, 7, '#9a8468', '#7a6650', 0.2);
        urbanHouse(px + 10, py - 6, 9, 6, '#9a8468', '#7a6650', -0.3);
        return;
      }
      /* 街道：从中心向四方的浅色路 */
      g.save();
      g.strokeStyle = 'rgba(226,214,180,.55)'; g.lineWidth = 3.4; g.lineCap = 'round';
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + d[0] * R, py + d[1] * R * 0.92); g.stroke();
      });
      g.restore();
      /* 城墙：4 段弧留 4 门，门口小方塔 */
      g.save();
      g.strokeStyle = wallC; g.lineWidth = 2.6;
      for (let qi = 0; qi < 4; qi++) {
        const a0 = qi * Math.PI / 2 + 0.34, a1 = (qi + 1) * Math.PI / 2 - 0.34;
        g.beginPath(); g.ellipse(px, py, R, R * 0.86, 0, a0, a1); g.stroke();
        const gx2 = px + Math.cos(qi * Math.PI / 2 + Math.PI / 4) * 0 + Math.cos(qi * Math.PI / 2) * R;
        const gy2 = py + Math.sin(qi * Math.PI / 2) * R * 0.86;
        g.fillStyle = wallC;
        g.fillRect(gx2 - 3.2, gy2 - 3.2, 6.4, 6.4);
      }
      g.restore();
      /* 城内建筑群：环状错落，避开中心广场与四条大街 */
      for (let hi = 0; hi < nH; hi++) {
        const ang = hi * (Math.PI * 2 / nH) + rand() * 0.7;
        const quart = Math.abs(((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4);
        if (quart < 0.17) continue;
        const rr2 = R * (0.42 + rand() * 0.36);
        urbanHouse(px + Math.cos(ang) * rr2, py + Math.sin(ang) * rr2 * 0.86, 7 + rand() * 4, 5.5 + rand() * 3, capital ? '#b08a5e' : '#a3825a', capital ? '#7a5a38' : '#6e5234', (rand() - 0.5) * 0.6);
      }
    } else if (kind === 'town') {
      /* 村镇：中心主屋外散布 5 间民居 */
      for (let hi = 0; hi < 5; hi++) {
        const ang = hi * (Math.PI * 2 / 5) + rand() * 0.8;
        const rr2 = 16 + rand() * 14;
        urbanHouse(px + Math.cos(ang) * rr2, py + Math.sin(ang) * rr2 * 0.85, 7.5, 6, '#a3825a', '#6e5234', (rand() - 0.5) * 0.7);
      }
    } else if (kind === 'water' && /港|渡|埠|湾/.test(nm)) {
      /* 港口：栈桥伸向最近海面 + 桥末端小船 */
      const gx = Math.min(GW - 1, Math.max(0, Math.round(px / CW - 0.5)));
      const gy = Math.min(GH - 1, Math.max(0, Math.round(py / CH - 0.5)));
      let dir = null;
      for (let di = 0; di < 8 && !dir; di++) {
        const d = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]][di];
        const ni = (gy + d[1]) * GW + (gx + d[0]);
        if (ni >= 0 && ni < GW * GH && ocean[ni]) dir = d;
      }
      if (dir) {
        g.save();
        g.strokeStyle = '#8a7050'; g.lineWidth = 3; g.lineCap = 'round';
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + dir[0] * 26, py + dir[1] * 22); g.stroke();
        g.lineWidth = 1.8;
        g.beginPath(); g.moveTo(px + dir[0] * 6, py + dir[1] * 5); g.lineTo(px + dir[0] * 20, py + dir[1] * 17); g.stroke();
        g.restore();
        g.fillStyle = '#6a4e32';
        g.beginPath();
        g.ellipse(px + dir[0] * 34, py + dir[1] * 29, 7, 3, Math.atan2(dir[1], dir[0]), 0, 7);
        g.fill();
      }
    }
  }

  const placed = [];
  const markers = [];
  const locs = locations || [];
  locs.forEach(function (loc) {
    const kind = kindOf(loc.name);
    let best = null, bestScore = -1;
    for (let s2 = 0; s2 < 800; s2++) {
      const i = Math.floor(rand() * E.length);
      if (E[i] < SEA && kind !== 'water') continue;
      /* 避让装饰城镇 */
      const spx = (i % GW) * CW + CW / 2, spy = ((i / GW) | 0) * CH + CH / 2;
      let tnear = false;
      for (let tk = 0; tk < decorTowns.length; tk++) {
        if (Math.hypot(decorTowns[tk].x - spx, decorTowns[tk].y - spy) < (decorTowns[tk].r || 82)) { tnear = true; break; }
      }
      if (tnear) continue;
      let sc = terrainFit(i, kind);
      if (sc <= 0) continue;
      const px = (i % GW) * CW + CW / 2, py = ((i / GW) | 0) * CH + CH / 2;
      let dmin = 1e9;
      placed.forEach(function (pp) { dmin = Math.min(dmin, Math.hypot(pp[0] - px, pp[1] - py)); });
      sc += Math.min(dmin / 170, 1) * 0.9;
      if (px > 110 && px < W - 110 && py > 90 && py < H - 80) sc += 0.2; else sc -= 1;
      /* 语义提示加分：AI / 规则给出的方位、海岸、地形偏好（软约束，永不硬失败）
         方位分带以大陆包围盒为基准；章节标题类非地理名跳过语义 */
      const hint = loc.hint || null;
      const nonGeoName = /^(第|[0-9０-９一二三四五六七八九十]+\s*[\.、．:：]|\d+\s*\.\s*\d+)|(总览|编年史|大事记|年表|附录|目录|简介|摘要|序章)$/.test(String(loc.name || '').trim());
      if (hint && hint.side && !nonGeoName) {
        const u = px / W, v = py / H;
        const sideOk = hint.side === 'north' ? v < LAND_B.tv
          : hint.side === 'south' ? v > LAND_B.bv
          : hint.side === 'east' ? u > LAND_B.ru
          : hint.side === 'west' ? u < LAND_B.lu
          : hint.side === 'northeast' ? (u > LAND_B.ru && v < LAND_B.tv)
          : hint.side === 'southeast' ? (u > LAND_B.ru && v > LAND_B.bv)
          : hint.side === 'southwest' ? (u < LAND_B.lu && v > LAND_B.bv)
          : hint.side === 'northwest' ? (u < LAND_B.lu && v < LAND_B.tv)
          : (u > LAND_B.lu && u < LAND_B.ru && v > LAND_B.tv && v < LAND_B.bv);
        sc += sideOk ? 5.5 : -7;
        if (hint.side !== 'center' && !sideOk) continue;
        if (hint.side === 'center') {
          /* 中部额外向大陆质心聚拢 */
          const dc = Math.hypot(px - landCx * W, py - landCy * H);
          sc -= Math.min(2.2, dc / 240);
        }
      }
      if (hint && hint.coast) {
        const gx = Math.min(GW - 1, Math.max(0, Math.round(px / CW - 0.5)));
        const gy = Math.min(GH - 1, Math.max(0, Math.round(py / CH - 0.5)));
        let nearSea = false;
        for (let dy = -4; dy <= 4 && !nearSea; dy++) for (let dx = -4; dx <= 4; dx++) {
          const nx2 = gx + dx, ny2 = gy + dy;
          if (nx2 < 0 || ny2 < 0 || nx2 >= GW || ny2 >= GH) continue;
          if (ocean[ny2 * GW + nx2]) { nearSea = true; break; }
        }
        sc += nearSea ? 1.2 : -2;
      }
      if (hint && hint.terrain) {
        const e2 = E[i], m2 = M[i];
        const tOk = hint.terrain === 'mountain' ? e2 > 0.72
          : hint.terrain === 'forest' ? (e2 > 0.55 && e2 < 0.78 && m2 >= 0.5)
          : hint.terrain === 'desert' ? m2 < 0.36
          : hint.terrain === 'lake' ? true
          : (e2 > 0.5 && e2 < 0.66);
        sc += tOk ? 1.0 : -0.5;
      }
      if (sc > bestScore) { bestScore = sc; best = [px, py]; }
    }
    if (!best) {
      /* 不伪造方位：在目标分区内找最近合适陆地；若该分区无陆地则留给后续诊断。 */
      const hint = loc.hint || {}, candidates = [];
      for (let i = 0; i < E.length; i++) {
        if (E[i] < SEA || terrainFit(i, kind) <= 0) continue;
        const px = (i % GW) * CW + CW / 2, py = ((i / GW) | 0) * CH + CH / 2;
        if (hint.side && hint.side !== 'center') {
          const u = px / W, v = py / H;
          const ok = hint.side === 'north' ? v < LAND_B.tv : hint.side === 'south' ? v > LAND_B.bv : hint.side === 'east' ? u > LAND_B.ru : hint.side === 'west' ? u < LAND_B.lu : hint.side === 'northeast' ? u > LAND_B.ru && v < LAND_B.tv : hint.side === 'southeast' ? u > LAND_B.ru && v > LAND_B.bv : hint.side === 'southwest' ? u < LAND_B.lu && v > LAND_B.bv : u < LAND_B.lu && v < LAND_B.tv;
          if (!ok) continue;
        }
        candidates.push([px, py]);
      }
      candidates.sort(function (a, b) {
        const ca = hint.side === 'center' ? Math.hypot(a[0] - landCx * W, a[1] - landCy * H) : 0;
        const cb = hint.side === 'center' ? Math.hypot(b[0] - landCx * W, b[1] - landCy * H) : 0;
        return ca - cb;
      });
      if (!candidates.length) { riverDiag.unplaced = (riverDiag.unplaced || 0) + 1; return; }
      best = candidates[0];
    }
    placed.push(best);
    const px = best[0], py = best[1];
    /* 地点符号只由可移动 marker 层绘制，底图不再重复烘焙房屋/城堡。 */
    /* 地点名称只由交互标记层绘制，底图保持无文字，拖动时不会留下残影。 */
    markers.push({
      id: uid(), x: +(px / W * 100).toFixed(2), y: +(py / H * 100).toFixed(2),
      name: loc.name, icon: loc.icon || '📍', color: COLOR[kind], entryId: loc.entryId || null,
      targetSide: loc.hint && loc.hint.side || '', targetTerrain: loc.hint && loc.hint.terrain || ''
    });
  });

  /* ---------- 海洋装饰：帆船 / 海蛇（经典奇幻地图元素，均在深海远离陆地） ---------- */
  (function () {
    const farFromLand = function (px, py) {
      const gx = Math.round(px / CW - 0.5), gy = Math.round(py / CH - 0.5);
      if (gx < 14 || gy < 14 || gx > GW - 15 || gy > GH - 15) return false;
      for (let dy = -10; dy <= 10; dy += 2) for (let dx = -10; dx <= 10; dx += 2) {
        if (E[(gy + dy) * GW + (gx + dx)] >= SEA - 0.02) return false;
      }
      return true;
    };
    const placed2 = [];
    /* 帆船 2-3 艘 */
    for (let si = 0; si < 90 && placed2.length < 2 + Math.floor(rand() * 2); si++) {
      const px = 130 + rand() * (W - 260), py = 110 + rand() * (H - 220);
      if (!farFromLand(px, py)) continue;
      if (placed2.some(function (p) { return Math.hypot(p[0] - px, p[1] - py) < 240; })) continue;
      placed2.push([px, py]);
      g.save();
      g.fillStyle = '#6a4e32';
      g.beginPath();
      g.moveTo(px - 9, py); g.quadraticCurveTo(px, py + 7, px + 9, py);
      g.quadraticCurveTo(px, py + 3.5, px - 9, py);
      g.closePath(); g.fill();
      g.strokeStyle = '#4a3826'; g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(px, py - 1); g.lineTo(px, py - 16); g.stroke();
      g.fillStyle = 'rgba(246,243,232,.95)';
      g.beginPath(); g.moveTo(px + 1, py - 15); g.lineTo(px + 10, py - 4); g.lineTo(px + 1, py - 4); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(px - 1, py - 14); g.lineTo(px - 8, py - 5); g.lineTo(px - 1, py - 5); g.closePath(); g.fill();
      g.fillStyle = '#b8543f';
      g.beginPath(); g.moveTo(px, py - 17); g.lineTo(px + 5, py - 15.5); g.lineTo(px, py - 14); g.closePath(); g.fill();
      /* 船尾航迹 */
      g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5; g.lineCap = 'round';
      g.beginPath(); g.moveTo(px - 10, py + 1.5); g.lineTo(px - 19, py + 3.5); g.stroke();
      g.beginPath(); g.moveTo(px - 10, py - 0.5); g.lineTo(px - 20, py - 2.5); g.stroke();
      g.restore();
    }
    /* 海蛇（约一半图出现） */
    if (rand() < 0.5) {
      for (let si = 0; si < 60; si++) {
        const px = 150 + rand() * (W - 300), py = 130 + rand() * (H - 260);
        if (!farFromLand(px, py)) continue;
        if (placed2.some(function (p) { return Math.hypot(p[0] - px, p[1] - py) < 220; })) continue;
        g.save();
        g.strokeStyle = 'rgba(46,94,74,.85)'; g.lineWidth = 3.4; g.lineCap = 'round';
        g.beginPath();
        g.moveTo(px - 14, py + 2);
        g.quadraticCurveTo(px - 7, py - 8, px, py);
        g.quadraticCurveTo(px + 7, py + 8, px + 14, py - 2);
        g.stroke();
        g.fillStyle = 'rgba(46,94,74,.92)';
        g.beginPath(); g.arc(px + 15.5, py - 2.8, 2.8, 0, 7); g.fill();
        g.fillStyle = 'rgba(46,94,74,.8)';
        g.beginPath(); g.moveTo(px + 12, py - 6); g.lineTo(px + 14, py - 11); g.lineTo(px + 17, py - 6); g.closePath(); g.fill();
        g.restore();
        break;
      }
    }
  })();

  /* ---------- 云影：柔和椭圆云层阴影飘过大陆与海洋（卫星图氛围） ---------- */
  (function () {
    const n = 5 + Math.floor(rand() * 3);
    for (let ci = 0; ci < n; ci++) {
      const cx2 = rand() * W, cy2 = rand() * H;
      const rw = 130 + rand() * 210, rh = 55 + rand() * 85, rot = rand() * Math.PI;
      g.save();
      g.translate(cx2, cy2);
      g.rotate(rot);
      const grad = g.createRadialGradient(0, 0, rw * 0.12, 0, 0, rw);
      grad.addColorStop(0, 'rgba(18,24,38,.11)');
      grad.addColorStop(0.7, 'rgba(18,24,38,.05)');
      grad.addColorStop(1, 'rgba(18,24,38,0)');
      g.fillStyle = grad;
      g.beginPath(); g.ellipse(0, 0, rw, rh, 0, 0, 7); g.fill();
      g.restore();
    }
  })();

  /* ---------- 势力范围（半透明色域 + 阵营名） ---------- */
  if (env.onProgress) env.onProgress(86, '正在渲染势力范围…');
  (function () {
    const facs = (factions || []).filter(function (f) { return f && f.name && (f.members || []).length; });
    if (!facs.length) return;
    function hexA(hex, a) {
      const h = String(hex).replace('#', '');
      if (h.length < 6) return hex;
      return 'rgba(' + parseInt(h.slice(0, 2), 16) + ',' + parseInt(h.slice(2, 4), 16) + ',' + parseInt(h.slice(4, 6), 16) + ',' + a + ')';
    }
    const FPAL = ['#6366f1', '#ef4444', '#10b981', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6', '#14b8a6'];
    /* Andrew 单调链凸包（用于势力边界虚线） */
    function hull(points) {
      if (points.length < 3) return points.slice();
      const p = points.slice().sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
      const cross = function (o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); };
      const lo = [];
      for (let i = 0; i < p.length; i++) {
        while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop();
        lo.push(p[i]);
      }
      const up = [];
      for (let i = p.length - 1; i >= 0; i--) {
        while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop();
        up.push(p[i]);
      }
      lo.pop(); up.pop();
      return lo.concat(up);
    }
    facs.forEach(function (f, fi) {
      const col = f.color || FPAL[fi % FPAL.length];
      const ms = markers.filter(function (mk) { return f.members.indexOf(mk.name) !== -1; });
      if (!ms.length) return;
      let cx = 0, cy = 0;
      ms.forEach(function (mk) { cx += mk.x / 100 * W; cy += mk.y / 100 * H; });
      cx /= ms.length; cy /= ms.length;
      /* 势力边界：≥3 成员用外扩凸包；2 成员近距用胶囊形、远距画两个独立领地圆；1 成员画单圆 */
      g.save();
      g.strokeStyle = hexA(col, 0.7); g.lineWidth = 2.4;
      g.setLineDash([11, 8]); g.lineJoin = 'round';
      const raw = ms.map(function (mk) { return [mk.x / 100 * W, mk.y / 100 * H]; });
      let path = null, dual = null, dualR = 0;
      if (raw.length >= 3) {
        path = hull(raw.map(function (p2) {
          return [cx + (p2[0] - cx) * 1.22, cy + (p2[1] - cy) * 1.22];
        }));
      } else if (raw.length === 2 && Math.hypot(raw[1][0] - raw[0][0], raw[1][1] - raw[0][1]) > 600) {
        /* 远距双成员：飞地——两个独立领地圆 */
        dual = raw;
        dualR = 96;
      } else {
        /* 胶囊点集：沿成员方向、两侧外扩 R，再求凸包得到圆角带 */
        const R = 76;
        const dx2 = raw.length === 2 ? raw[1][0] - raw[0][0] : 1;
        const dy2 = raw.length === 2 ? raw[1][1] - raw[0][1] : 0;
        const dl = Math.hypot(dx2, dy2) || 1;
        const ux = dx2 / dl, uy = dy2 / dl, nx2 = -uy, ny2 = ux;
        const anchors = raw.length === 2 ? [raw[0], [(raw[0][0] + raw[1][0]) / 2, (raw[0][1] + raw[1][1]) / 2], raw[1]] : [raw[0]];
        const pts2 = [];
        anchors.forEach(function (a, ai) {
          const isEnd = ai === 0 || ai === anchors.length - 1;
          pts2.push([a[0] + nx2 * R, a[1] + ny2 * R], [a[0] - nx2 * R, a[1] - ny2 * R]);
          if (!isEnd) pts2.push([a[0] + ux * R * 0.6, a[1] + uy * R * 0.6], [a[0] - ux * R * 0.6, a[1] - uy * R * 0.6]);
        });
        path = hull(pts2);
      }
      let top = null;
      if (dual) {
        dual.forEach(function (d2) {
          g.beginPath(); g.arc(d2[0], d2[1], dualR, 0, 7);
          g.fillStyle = hexA(col, 0.13); g.fill();
          g.stroke();
          if (!top || d2[1] - dualR < top[1]) top = [d2[0], d2[1] - dualR];
        });
      } else {
        g.beginPath();
        g.moveTo(path[0][0], path[0][1]);
        for (let hi = 1; hi < path.length; hi++) g.lineTo(path[hi][0], path[hi][1]);
        g.closePath();
        /* 色域：边界内整体淡染 + 每个成员周围局部加深 */
        g.fillStyle = hexA(col, 0.13);
        g.fill();
        g.stroke();
        top = path[0];
        for (let hi = 1; hi < path.length; hi++) if (path[hi][1] < top[1]) top = path[hi];
      }
      g.restore();
      ms.forEach(function (mk) {
        const mx2 = mk.x / 100 * W, my2 = mk.y / 100 * H;
        const grad = g.createRadialGradient(mx2, my2, 8, mx2, my2, 130);
        grad.addColorStop(0, hexA(col, 0.16));
        grad.addColorStop(1, hexA(col, 0));
        g.fillStyle = grad;
        g.beginPath(); g.arc(mx2, my2, 130, 0, 7); g.fill();
      });
    });
  })();

  /* ---------- 地点间道路（最小生成树 + 绕山弧线 + 跨河桥梁） ---------- */
  if (env.onProgress) env.onProgress(90, '正在修筑道路与桥梁…');
  (function () {
    if (markers.length < 2) return;
    const pts = markers.map(function (mk) { return [mk.x / 100 * W, mk.y / 100 * H]; });
    const inTree = [0], edges = [];
    while (inTree.length < pts.length) {
      let bi = -1, bj = -1, bd = 1e9;
      inTree.forEach(function (a) {
        for (let b2 = 0; b2 < pts.length; b2++) {
          if (inTree.indexOf(b2) !== -1) continue;
          const d = Math.hypot(pts[a][0] - pts[b2][0], pts[a][1] - pts[b2][1]);
          if (d < bd) { bd = d; bi = a; bj = b2; }
        }
      });
      inTree.push(bj);
      edges.push([bi, bj]);
    }
    const roadSamples = [];   /* 每条边的曲线采样点（桥梁检测用） */
    edges.forEach(function (ed) {
      const ax = pts[ed[0]][0], ay = pts[ed[0]][1], bx2 = pts[ed[1]][0], by2 = pts[ed[1]][1];
      const mx = (ax + bx2) / 2, my = (ay + by2) / 2;
      /* 中点落在高山区则加大弯曲绕行，平原则轻弧 */
      const mi = Math.min(GW - 1, Math.max(0, Math.round(mx / CW - 0.5))) + Math.min(GH - 1, Math.max(0, Math.round(my / CH - 0.5))) * GW;
      const lift = E[mi] > 0.78 ? 62 : (E[mi] > 0.68 ? 34 : 16);
      const dx = bx2 - ax, dy = by2 - ay, len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len, side = ((ed[0] * 7 + ed[1] * 13) % 2) ? 1 : -1;
      const cxp = mx + nx * lift * side, cyp = my + ny * lift * side;
      /* 道路分级：都城干道（陆地）/ 普通路 / 跨海航线 */
      const isHighway = /都|王城|皇/.test(String(markers[ed[0]].name) + String(markers[ed[1]].name));
      const isSea = ocean[Math.min(GH - 1, Math.max(0, Math.round(my / CH - 0.5))) * GW + Math.min(GW - 1, Math.max(0, Math.round(mx / CW - 0.5)))] === 1;
      g.save();
      if (isSea) {
        /* 跨海航线：蓝灰细虚线，读作渡海航路 */
        g.strokeStyle = 'rgba(52,88,124,.5)';
        g.lineWidth = 1.6;
        g.setLineDash([3, 8]);
      } else if (isHighway) {
        g.strokeStyle = 'rgba(122,94,62,.72)';
        g.lineWidth = 2.7;
        g.setLineDash([9, 4]);
      } else {
        g.strokeStyle = 'rgba(139,109,79,.55)';
        g.lineWidth = 1.9;
        g.setLineDash([6, 5]);
      }
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(cxp, cyp, bx2, by2);
      g.stroke();
      g.restore();
      /* 采样曲线点 */
      const smp = [];
      for (let t = 0; t <= 1.0001; t += 0.08) {
        const it = 1 - t;
        smp.push([it * it * ax + 2 * it * t * cxp + t * t * bx2, it * it * ay + 2 * it * t * cyp + t * t * by2]);
      }
      roadSamples.push(smp);
    });
    /* 桥梁：道路采样点落在河道附近处画木板桥（每图最多 4 座） */
    const bridges = [];
    roadSamples.forEach(function (smp) {
      for (let si = 1; si < smp.length - 1; si++) {
        if (bridges.length >= 4) break;
        const p = smp[si];
        if (bridges.some(function (b) { return Math.hypot(b[0] - p[0], b[1] - p[1]) < 26; })) continue;
        for (let rl = 0; rl < riverPolylines.length; rl++) {
          const rp = riverPolylines[rl];
          for (let rj = 1; rj < rp.length; rj++) {
            if (Math.hypot(rp[rj][0] - p[0], rp[rj][1] - p[1]) < 5.5) {
              bridges.push([p[0], p[1], Math.atan2(rp[rj][1] - rp[rj - 1][1], rp[rj][0] - rp[rj - 1][0])]);
              break;
            }
          }
          if (bridges.length && bridges[bridges.length - 1][0] === p[0] && bridges[bridges.length - 1][1] === p[1]) break;
        }
      }
    });
    bridges.forEach(function (b) {
      g.save();
      g.translate(b[0], b[1]);
      g.rotate(b[2] + Math.PI / 2);
      /* 桥面：两条平行板线 */
      g.strokeStyle = '#8a6a44'; g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(-7, -3.5); g.lineTo(7, -3.5); g.stroke();
      g.beginPath(); g.moveTo(-7, 3.5); g.lineTo(7, 3.5); g.stroke();
      /* 栏杆短柱 */
      g.lineWidth = 1.4;
      for (let pi = -2; pi <= 2; pi++) {
        g.beginPath(); g.moveTo(pi * 3, -3.5); g.lineTo(pi * 3, 3.5); g.stroke();
      }
      g.restore();
    });
  })();

  /* ---------- 罗盘 ---------- */
  if (env.onProgress) env.onProgress(94, '正在装订罗盘与图例…');
  (function () {
    const cx = W - 96, cy = 108, r = 48;
    g.save();
    g.fillStyle = 'rgba(255,252,240,.9)';
    g.beginPath(); g.arc(cx, cy, r + 10, 0, 7); g.fill();
    g.strokeStyle = '#6b5a3f'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, r + 10, 0, 7); g.stroke();
    g.beginPath(); g.arc(cx, cy, r + 4, 0, 7); g.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      g.fillStyle = i % 2 ? '#b7a685' : '#6b5a3f';
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(a - 0.15) * (i % 2 ? r * 0.55 : r), cy + Math.sin(a - 0.15) * (i % 2 ? r * 0.55 : r));
      g.lineTo(cx + Math.cos(a + 0.15) * (i % 2 ? r * 0.55 : r), cy + Math.sin(a + 0.16) * (i % 2 ? r * 0.55 : r));
      g.closePath(); g.fill();
    }
    g.fillStyle = '#3c3125'; g.font = 'bold 20px serif'; g.textAlign = 'center';
    g.fillText('N', cx, cy - r - 15);
    g.restore();
  })();

  /* ---------- 比例尺 ---------- */
  (function () {
    const bx = W - 310, by = H - 54, bw = 200;
    g.save();
    g.fillStyle = 'rgba(255,252,240,.9)';
    g.fillRect(bx - 12, by - 28, bw + 24, 48);
    g.strokeStyle = '#6b5a3f'; g.lineWidth = 1.4;
    g.strokeRect(bx - 12, by - 28, bw + 24, 48);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? '#6b5a3f' : '#f4ead2';
      g.fillRect(bx + i * bw / 4, by - 6, bw / 4, 8);
    }
    g.strokeStyle = '#3c3125'; g.strokeRect(bx, by - 6, bw, 8);
    g.fillStyle = '#3c3125'; g.font = '12px "Segoe UI"'; g.textAlign = 'center';
    if (env.lang && env.lang !== 'zh') { g.fillText('0', bx, by - 11); g.fillText('50', bx + bw / 2, by - 11); g.fillText('100 km', bx + bw, by - 11); }
    else { g.fillText('0', bx, by - 11); g.fillText('100', bx + bw / 2, by - 11); g.fillText('200 里', bx + bw, by - 11); }
    g.restore();
  })();

  /* ---------- 图例 ---------- */
  (function () {
    const lx = 34, ly = H - 200, lw2 = 18, lh = 156;
    g.save();
    g.fillStyle = 'rgba(255,252,240,.9)';
    g.fillRect(lx - 14, ly - 34, 124, lh + 58);
    g.strokeStyle = '#6b5a3f'; g.lineWidth = 1.4;
    g.strokeRect(lx - 14, ly - 34, 124, lh + 58);
    g.fillStyle = PAPER.ink; g.font = 'bold 13px "Microsoft YaHei"'; g.textAlign = 'left';
    g.fillText((env.lang && env.lang !== 'zh') ? 'Elevation · contour +7' : '高程 · 等高线间距 +7', lx - 5, ly - 13);
    const bands = (env.lang && env.lang !== 'zh')
      ? [[230, 233, 240, 'Snow line'], [138, 122, 108, 'High mtns'], [132, 130, 100, 'Hills'], [96, 150, 96, 'Forest'], [224, 210, 168, 'Coast'], [88, 156, 204, 'Ocean']]
      : [[230, 233, 240, '雪线'], [138, 122, 108, '高山'], [132, 130, 100, '丘陵'], [96, 150, 96, '林原'], [224, 210, 168, '海岸'], [88, 156, 204, '海洋']];
    bands.forEach(function (b2, i) {
      g.fillStyle = 'rgb(' + b2[0] + ',' + b2[1] + ',' + b2[2] + ')';
      g.fillRect(lx, ly + i * (lh / 6), lw2, lh / 6);
      g.fillStyle = PAPER.ink; g.font = '11px "Microsoft YaHei"';
      g.fillText(b2[3], lx + lw2 + 8, ly + i * (lh / 6) + 16);
    });
    g.strokeStyle = PAPER.border; g.strokeRect(lx, ly, lw2, lh);
    g.restore();
  })();

  /* ---------- 大陆注记 ---------- */
  /* 大陆名称不烘焙到底图；地点与区域名称统一由可交互图层承载。 */

  /* ---------- 坐标刻度 ---------- */
  g.save();
  g.font = '11px "Segoe UI"'; g.fillStyle = 'rgba(60,50,36,.5)'; g.textAlign = 'center';
  const COLS = 'ABCDEFGH';
  for (let i = 0; i < 8; i++) {
    const tx2 = 18 + (W - 36) * (i + 0.5) / 8;
    g.fillText(COLS[i], tx2, 30); g.fillText(COLS[i], tx2, H - 22);
  }
  g.textAlign = 'left';
  for (let i = 0; i < 5; i++) {
    const ty2 = 18 + (H - 36) * (i + 0.5) / 5;
    g.fillText(String(i + 1), 24, ty2 + 4); g.fillText(String(i + 1), W - 34, ty2 + 4);
  }
  g.restore();

  /* ---------- 纸张纹理 ---------- */
  g.save();
  const grainCount = visualStyle === 'paper' ? 900 : visualStyle === 'nautical' ? 1400 : 3600;
  for (let i = 0; i < grainCount; i++) {
    const gx3 = decorRand() * W, gy3 = decorRand() * H;
    g.fillStyle = visualStyle === 'paper' ? (decorRand() < .5 ? 'rgba(40,58,48,.018)' : 'rgba(255,255,255,.06)')
      : visualStyle === 'nautical' ? (decorRand() < .5 ? 'rgba(34,73,91,.025)' : 'rgba(255,255,255,.04)')
      : (decorRand() < 0.5 ? 'rgba(40,30,20,.045)' : 'rgba(255,255,255,.035)');
    g.fillRect(gx3, gy3, visualStyle === 'parchment' ? 1.8 : 1.25, visualStyle === 'parchment' ? 1.8 : 1.25);
  }
  if (visualStyle === 'parchment') {
    g.strokeStyle = 'rgba(100,72,42,.08)'; g.lineWidth = 1;
    for (let i = 0; i < 55; i++) {
      const x = decorRand() * W, y = decorRand() * H, len = 14 + decorRand() * 72;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + len * .5, y + (decorRand() - .5) * 3, x + len, y + (decorRand() - .5) * 4); g.stroke();
    }
  }
  g.restore();

  /* ---------- 标题与边框 ---------- */
  if (env.onProgress) env.onProgress(97, '正在题写地图标题…');
  g.save();
  g.fillStyle = PAPER.base;
  g.globalAlpha = visualStyle === 'paper' ? .92 : .95;
  const enLang = !!(env.lang && env.lang !== 'zh');
  const tw = enLang ? Math.min(620, 120 + String(mapName).length * 14) : Math.min(560, 200 + String(mapName).length * 26);
  g.fillRect(34, 30, tw, 58);
    g.strokeStyle = PAPER.border; g.lineWidth = 2; g.strokeRect(34, 30, tw, 58);
    g.strokeRect(40, 36, tw - 12, 46);
    g.fillStyle = PAPER.ink;
  g.font = 'bold 30px "Microsoft YaHei", serif'; g.textAlign = 'left';
  g.fillText(String(mapName).slice(0, enLang ? 44 : 18), 56, 68);
  g.restore();
  g.strokeStyle = PAPER.border; g.lineWidth = visualStyle === 'nautical' ? 3 : 6; g.strokeRect(8, 8, W - 16, H - 16);
  g.strokeStyle = visualStyle === 'paper' ? 'rgba(83,100,92,.42)' : PAPER.border; g.lineWidth = 2; g.strokeRect(18, 18, W - 36, H - 36);
  /* 四角菱形饰钉 */
  [[26, 26], [W - 26, 26], [26, H - 26], [W - 26, H - 26]].forEach(function (cp) {
    g.save();
    g.translate(cp[0], cp[1]);
    g.rotate(Math.PI / 4);
    g.fillStyle = '#6b5a3f';
    g.fillRect(-7, -7, 14, 14);
    g.fillStyle = '#e8dcc0';
    g.fillRect(-3.2, -3.2, 6.4, 6.4);
    g.restore();
  });

  /* 紧凑的地形采样网格供剖面与专题图层复用；避免保存全分辨率浮点场。 */
  const TW = 256, TH = 160, terrainBytes = new Uint8Array(TW * TH * 3);
  for (let ty = 0; ty < TH; ty++) for (let tx = 0; tx < TW; tx++) {
    const gx = Math.min(GW - 1, Math.round(tx / (TW - 1) * (GW - 1)));
    const gy = Math.min(GH - 1, Math.round(ty / (TH - 1) * (GH - 1)));
    const src = gy * GW + gx, dst = (ty * TW + tx) * 3;
    terrainBytes[dst] = Math.round(Math.max(0, Math.min(1, E[src])) * 255);
    terrainBytes[dst + 1] = Math.round(Math.max(0, Math.min(1, M[src])) * 255);
    terrainBytes[dst + 2] = ocean[src] ? 1 : (E[src] < SEA ? 2 : 0);
  }
  let terrainBin = '';
  for (let ti = 0; ti < terrainBytes.length; ti += 0x8000) {
    terrainBin += String.fromCharCode.apply(null, terrainBytes.subarray(ti, Math.min(ti + 0x8000, terrainBytes.length)));
  }
  const terrain = { version: 1, width: TW, height: TH, seaLevel: Math.round(SEA * 255), data: btoa(terrainBin) };
  /* JPEG 输出：3200×2000 大图用 0.84 控制体积，比 PNG 小约 90%，利于存储与协同同步 */
  return { canvas: c, w: W, h: H, markers: markers, diag: riverDiag, terrain: terrain, visualStyle: visualStyle };
};

  root.WFMapGen = { generate: autoMapImageImpl, drawContours: drawContours,
    relativeElevation: relativeElevation, reliefHeight: reliefHeight, terrainBand: terrainBand };
})(typeof self !== 'undefined' ? self : this);
