// shoulder_track.mjs — 肩の領域の、境目の上下の動きを追う。画面を使わない、純粋な計算。
//   帯の列ごとに、最初のコマの「縦の明るさの並び」をとっておき、いまのコマで、それが上下にどれだけずれたかを、
//   1画素より細かい精度で求める(上下の1方向だけの Lucas-Kanade 法)。横の動きは見ない(なめらかな境目では、分からないため)。
export const SH_TRACK = {     // ★ すべて仮の値
  side: 2,                    // 列のまわり、左右この画素まで平均する(ざらつきを減らす)
  margin: 10,                 // 切り出す範囲の、帯の外側の余裕(画素)
  minScore: 4,                // 縦の明るさの変化の強さ(傾きの2乗の平均)の下限。これより弱い列は使わない
  minColumns: 5,              // 使える列がこれより少ないと、測らない
  iterations: 20,
  eps: 0.002,
  minCorr: 0.5,               // 基準の並びとの似ぐあいの下限。下回ると「見失い」
  maxShift: 6,                // 基準からのずれの上限(画素)
  rebaseShift: 3,             // ずれの中央値がこれを超えたら、基準を取り直す
  jumpPx: 1.5,                // 1コマで、これより大きく動いたら「大きく動いた」
};

// 帯を切り出す四角(映像の画素、整数)
export function bandBox(band, vw, vh, opt = SH_TRACK) {
  if (!band?.line?.length) return null;
  const xs = band.line.map((p) => p.x), ys = band.line.map((p) => p.y), pad = band.half + opt.margin;
  const x = Math.max(0, Math.floor(Math.min(...xs) - opt.side - 1)), y = Math.max(0, Math.floor(Math.min(...ys) - pad));
  const w = Math.min(vw, Math.ceil(Math.max(...xs) + opt.side + 2)) - x, h = Math.min(vh, Math.ceil(Math.max(...ys) + pad + 1)) - y;
  return w > 2 && h > 2 ? { x, y, w, h } : null;
}

// 列 x の、中心 cy(小数)から上下 n 画素の並びを out に入れる。画像の外にかかる時は false
function profile(gray, w, h, x, cy, n, out, opt) {
  const top = Math.floor(cy - n), f = cy - n - top;
  if (top < 0 || top + 2 * n + 1 >= h) return false;
  const x0 = Math.max(0, x - opt.side), x1 = Math.min(w - 1, x + opt.side);
  for (let k = 0; k <= 2 * n; k++) {
    let sum = 0;
    for (let i = x0; i <= x1; i++) sum += gray[(top + k) * w + i] * (1 - f) + gray[(top + k + 1) * w + i] * f;
    out[k] = sum / (x1 - x0 + 1);
  }
  return true;
}

// 基準の並び(平均を引いたもの)と、その上下の傾き。弱すぎる時は null
function template(gray, w, h, x, cy, n, opt) {
  const wide = new Float64Array(2 * n + 3);
  if (!profile(gray, w, h, x, cy, n + 1, wide, opt)) return null;
  const len = 2 * n + 1, t = new Float64Array(len), g = new Float64Array(len);
  let mt = 0, mg = 0;
  for (let k = 0; k < len; k++) { t[k] = wide[k + 1]; g[k] = (wide[k + 2] - wide[k]) / 2; mt += t[k]; mg += g[k]; }
  mt /= len; mg /= len;
  let gg = 0, tt = 0;
  for (let k = 0; k < len; k++) { t[k] -= mt; g[k] -= mg; gg += g[k] * g[k]; tt += t[k] * t[k]; }
  const score = wide.reduce((s, v, k) => (k && k < wide.length - 1 ? s + ((wide[k + 1] - wide[k - 1]) / 2) ** 2 : s), 0) / len;
  return score >= opt.minScore && gg > 1e-6 && tt > 1e-6 ? { cy, t, g, gg, norm: Math.sqrt(tt), score, buf: new Float64Array(len) } : null;
}

// 基準の並びが、いまの画像で、上下にどれだけずれたか(下が正)
function track(tpl, gray, w, h, x, n, d0, opt) {
  const buf = tpl.buf, len = 2 * n + 1;
  let d = d0, corr = 0;
  for (let it = 0; it < opt.iterations; it++) {
    if (!profile(gray, w, h, x, tpl.cy + d, n, buf, opt)) return { ok: false, d, corr: 0 };
    let mean = 0;
    for (let k = 0; k < len; k++) mean += buf[k];
    mean /= len;
    let ss = 0, dot = 0;
    for (let k = 0; k < len; k++) { buf[k] -= mean; ss += buf[k] * buf[k]; dot += buf[k] * tpl.t[k]; }
    const norm = Math.sqrt(ss);
    if (!(norm > 1e-6)) return { ok: false, d, corr: 0 };
    corr = dot / (norm * tpl.norm);
    const gain = tpl.norm / norm;   // 明るさの濃さの変化は、そろえる
    let b = 0;
    for (let k = 0; k < len; k++) b += tpl.g[k] * (buf[k] * gain - tpl.t[k]);
    const step = b / tpl.gg;
    d -= step;
    if (Math.abs(d - d0) > opt.maxShift) return { ok: false, d, corr };
    if (Math.abs(step) < opt.eps) break;
  }
  return { ok: corr >= opt.minCorr && Math.abs(d) <= opt.maxShift, d, corr };
}

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 1回の測定の間、同じ列を追う。band: { line, half }(映像の画素)。box: bandBox の四角。gray: 最初のコマの box の明るさ
// update の返り値の y は「最初のコマからの、上下のずれ」(画素。下が正)
export function createShoulderTracker(band, box, gray, opt = SH_TRACK) {
  const w = box.w, h = box.h, n = Math.max(4, Math.round(band.half));
  const columns = band.line.map((p, index) => {
    const x = Math.round(p.x - box.x), cy = p.y - box.y, tpl = x >= 0 && x < w ? template(gray, w, h, x, cy, n, opt) : null;
    return tpl && { x, index, tpl, y0: cy, base: 0, d: 0, y: 0, ok: true };
  }).filter(Boolean);
  const N = columns.length;
  function update(frame) {
    const y = new Float32Array(N), ok = new Uint8Array(N), steps = [], shifts = [];
    let lost = 0;
    for (let i = 0; i < N; i++) {
      const c = columns[i];
      let r = track(c.tpl, frame, w, h, c.x, n, c.d, opt);
      if (!r.ok) r = track(c.tpl, frame, w, h, c.x, n, 0, opt);
      if (r.ok) {
        const next = c.base + r.d;
        if (c.ok) steps.push(Math.abs(next - c.y));
        c.d = r.d; c.y = next; shifts.push(Math.abs(r.d));
      } else lost++;
      c.ok = r.ok; y[i] = c.y; ok[i] = r.ok ? 1 : 0;
    }
    const mostlyLost = N === 0 || lost > N / 2, step = median(steps), jumped = step > opt.jumpPx, lostShare = N ? lost / N : 1;
    if (mostlyLost || median(shifts) > opt.rebaseShift) {
      for (const c of columns) { const tpl = template(frame, w, h, c.x, c.y0 + c.y, n, opt); if (tpl) { c.tpl = tpl; c.base = c.y; c.d = 0; } }
    }
    return { y, ok, moved: mostlyLost || jumped, jumped, mostlyLost, lost, step, lostShare };
  }
  // columns: 追う列の、最初の位置(映像の画素)と、帯の線の何番目か
  return { count: N, usable: N >= opt.minColumns, update, columns: columns.map((c) => ({ x: c.x + box.x, y: c.y0 + box.y, index: c.index })) };
}
