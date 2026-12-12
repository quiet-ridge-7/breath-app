// track.mjs — 枠の中の「模様のはっきりした点」を選んで、1画素より細かい精度で追う(Lucas-Kanade 法)。
//   画面(DOM)を使わない、純粋な計算だけ。Node でも試験できる。
export const TR = {
  maxPoints: 40,     // 追う点の数(多くても、これだけ)
  minPoints: 8,      // これより少ないと、測れない
  half: 10,          // 点のまわりの窓(21 × 21 画素)
  margin: 14,        // 枠の端から、これより内側で、点を選ぶ
  grid: 7,           // 点を散らすための、区切り(7 × 7)
  minDist: 12,       // 点どうしの、最小の間隔
  minScore: 0.6,     // 模様の強さの下限(小さいほうの固有値。ならした画像の、明るさの傾きの2乗の平均)  ★仮の値
  iterations: 20,
  eps: 0.002,
  minCorr: 0.5,      // 基準の模様との似ぐあい(1 が同じ)。下回ると、その点は「見失い」
  maxShift: 6,       // 基準からのずれが、これを超えた点は「見失い」
  rebaseShift: 3,    // ずれの中央値が、これを超えたら、基準を取り直す
  jumpPx: 1.5,       // 1コマで、これより大きく動いたら「大きく動いた」
};

export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
  return g;
}

// 3 × 3 の、軽いぼかし(1-2-1)。カメラの細かいざらつきを、減らす。
export function blur(src, w, h) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) tmp[r + x] = (src[r + Math.max(0, x - 1)] + 2 * src[r + x] + src[r + Math.min(w - 1, x + 1)]) / 4;
  }
  for (let y = 0; y < h; y++) {
    const r = y * w, a = Math.max(0, y - 1) * w, b = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) out[r + x] = (tmp[a + x] + 2 * tmp[r + x] + tmp[b + x]) / 4;
  }
  return out;
}

// 模様の強い点を、枠全体に散らして選ぶ(Shi-Tomasi: 小さいほうの固有値)
export function selectPoints(gray, w, h, opt = TR) {
  const m = opt.margin, r = 7;   // r: 点数を出す窓の半径(15 × 15)
  if (w < 2 * m + 4 || h < 2 * m + 4) return [];
  const W = w + 1;
  const sxx = new Float64Array(W * (h + 1)), syy = new Float64Array(W * (h + 1)), sxy = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let rx = 0, ry = 0, rz = 0;
    for (let x = 0; x < w; x++) {
      let gx = 0, gy = 0;
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        gx = (gray[y * w + x + 1] - gray[y * w + x - 1]) / 2;
        gy = (gray[(y + 1) * w + x] - gray[(y - 1) * w + x]) / 2;
      }
      rx += gx * gx; ry += gy * gy; rz += gx * gy;
      const i = (y + 1) * W + x + 1, up = y * W + x + 1;
      sxx[i] = sxx[up] + rx; syy[i] = syy[up] + ry; sxy[i] = sxy[up] + rz;
    }
  }
  const box = (s, x, y) => s[(y + r + 1) * W + x + r + 1] - s[(y - r) * W + x + r + 1] - s[(y + r + 1) * W + x - r] + s[(y - r) * W + x - r];
  const area = (2 * r + 1) * (2 * r + 1);
  const best = new Map();
  const cw = (w - 2 * m) / opt.grid, ch = (h - 2 * m) / opt.grid;
  for (let y = m; y < h - m; y += 2) {
    for (let x = m; x < w - m; x += 2) {
      const a = box(sxx, x, y) / area, c = box(syy, x, y) / area, b = box(sxy, x, y) / area;
      const score = (a + c - Math.sqrt((a - c) * (a - c) + 4 * b * b)) / 2;
      if (score < opt.minScore || (opt.accept && !opt.accept(x, y))) continue;   // accept: 点を選んでよい場所(任意)
      const key = Math.min(opt.grid - 1, Math.floor((x - m) / cw)) + "," + Math.min(opt.grid - 1, Math.floor((y - m) / ch));
      const cur = best.get(key);
      if (!cur || score > cur.score) best.set(key, { x, y, score });
    }
  }
  const sorted = [...best.values()].sort((p, q) => q.score - p.score);
  const out = [];
  for (const p of sorted) {
    if (out.length >= opt.maxPoints) break;
    if (out.every((q) => Math.hypot(p.x - q.x, p.y - q.y) >= opt.minDist)) out.push(p);
  }
  return out;
}

// 点 (cx, cy) のまわりの「基準の模様」を、とっておく
function makeTemplate(gray, w, h, cx, cy, opt) {
  const n = opt.half, size = 2 * n + 1, len = size * size;
  if (cx - n - 1 < 0 || cy - n - 1 < 0 || cx + n + 1 >= w || cy + n + 1 >= h) return null;
  const t = new Float64Array(len), gx = new Float64Array(len), gy = new Float64Array(len);
  let k = 0, mt = 0, mx = 0, my = 0;
  for (let dy = -n; dy <= n; dy++) {
    for (let dx = -n; dx <= n; dx++, k++) {
      const i = (cy + dy) * w + cx + dx;
      t[k] = gray[i]; gx[k] = (gray[i + 1] - gray[i - 1]) / 2; gy[k] = (gray[i + w] - gray[i - w]) / 2;
      mt += t[k]; mx += gx[k]; my += gy[k];
    }
  }
  mt /= len; mx /= len; my /= len;
  let hxx = 0, hyy = 0, hxy = 0, ss = 0;
  for (k = 0; k < len; k++) { t[k] -= mt; gx[k] -= mx; gy[k] -= my; hxx += gx[k] * gx[k]; hyy += gy[k] * gy[k]; hxy += gx[k] * gy[k]; ss += t[k] * t[k]; }
  const det = hxx * hyy - hxy * hxy;
  if (!(det > 1e-6) || !(ss > 1e-6)) return null;
  return { cx, cy, t, gx, gy, hxx, hyy, hxy, det, norm: Math.sqrt(ss), buf: new Float64Array(len) };
}

// 基準の模様が、いまの画像の、どこにあるか(ずれ dx, dy)を、求める。ずれの初めの見当は (dx0, dy0)
export function trackPoint(tpl, gray, w, h, dx0 = 0, dy0 = 0, opt = TR) {
  const n = opt.half, size = 2 * n + 1, len = size * size, buf = tpl.buf;
  let dx = dx0, dy = dy0, corr = 0;
  for (let it = 0; it < opt.iterations; it++) {
    const px = tpl.cx + dx - n, py = tpl.cy + dy - n;
    const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy;
    if (ix < 0 || iy < 0 || ix + size >= w || iy + size >= h) return { ok: false, dx, dy, corr: 0 };
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    let k = 0, mean = 0;
    for (let j = 0; j < size; j++) {
      let i = (iy + j) * w + ix;
      for (let q = 0; q < size; q++, i++, k++) { const v = w00 * gray[i] + w10 * gray[i + 1] + w01 * gray[i + w] + w11 * gray[i + w + 1]; buf[k] = v; mean += v; }
    }
    mean /= len;
    let ss = 0, dot = 0;
    for (k = 0; k < len; k++) { const v = buf[k] - mean; buf[k] = v; ss += v * v; dot += v * tpl.t[k]; }
    const norm = Math.sqrt(ss);
    if (!(norm > 1e-6)) return { ok: false, dx, dy, corr: 0 };
    corr = dot / (norm * tpl.norm);
    const gain = tpl.norm / norm;   // 明るさの濃さの変化も、そろえる
    let bx = 0, by = 0;
    for (k = 0; k < len; k++) { const e = buf[k] * gain - tpl.t[k]; bx += tpl.gx[k] * e; by += tpl.gy[k] * e; }
    const sx = (tpl.hyy * bx - tpl.hxy * by) / tpl.det, sy = (tpl.hxx * by - tpl.hxy * bx) / tpl.det;
    dx -= sx; dy -= sy;
    if (Math.abs(dx - dx0) > opt.maxShift || Math.abs(dy - dy0) > opt.maxShift) return { ok: false, dx, dy, corr };
    if (Math.hypot(sx, sy) < opt.eps) break;
  }
  const ok = corr >= opt.minCorr && Math.hypot(dx, dy) <= opt.maxShift;
  return { ok, dx, dy, corr };
}

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 1回の測定の間、同じ点を追い続ける。結果の x, y は「最初のコマからの、ずれ」(画素)
export function createTracker(gray, w, h, opt = TR) {
  const pts = selectPoints(gray, w, h, opt).map((p) => ({ tpl: makeTemplate(gray, w, h, p.x, p.y, opt), x0: p.x, y0: p.y, score: p.score, baseX: 0, baseY: 0, dx: 0, dy: 0, x: 0, y: 0, ok: true })).filter((p) => p.tpl);
  const N = pts.length;
  function rebase(frame) {
    for (const p of pts) {
      const cx = Math.round(p.x0 + p.x), cy = Math.round(p.y0 + p.y);
      const tpl = makeTemplate(frame, w, h, cx, cy, opt);
      if (tpl) { p.tpl = tpl; p.baseX = p.x; p.baseY = p.y; p.dx = 0; p.dy = 0; }
    }
  }
  function update(frame) {
    const x = new Float32Array(N), y = new Float32Array(N), ok = new Uint8Array(N), steps = [], shifts = [];
    let lost = 0;
    for (let i = 0; i < N; i++) {
      const p = pts[i];
      let r = trackPoint(p.tpl, frame, w, h, p.dx, p.dy, opt);
      if (!r.ok) r = trackPoint(p.tpl, frame, w, h, 0, 0, opt);   // 直前の見当がはずれた時は、基準の位置から、もう一度
      if (r.ok) {
        const nx = p.baseX + r.dx, ny = p.baseY + r.dy;
        if (p.ok) steps.push(Math.hypot(nx - p.x, ny - p.y));
        p.dx = r.dx; p.dy = r.dy; p.x = nx; p.y = ny; shifts.push(Math.hypot(r.dx, r.dy));
      } else lost++;
      p.ok = r.ok; x[i] = p.x; y[i] = p.y; ok[i] = r.ok ? 1 : 0;
    }
    const mostlyLost = N === 0 || lost > N / 2;
    const step = median(steps), jumped = step > opt.jumpPx, lostShare = N ? lost / N : 1;
    const moved = mostlyLost || jumped;
    let rebased = false;
    if (mostlyLost || median(shifts) > opt.rebaseShift) { rebase(frame); rebased = true; }
    return { x, y, ok, moved, jumped, mostlyLost, rebased, lost, step, lostShare };
  }
  const positions = () => pts.map((p) => ({ x: p.x0 + p.x, y: p.y0 + p.y, ok: p.ok, score: p.score }));
  return { count: N, update, positions };
}
