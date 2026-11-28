// collar.mjs — 首の下から「襟の線」(左右につながる、はっきりした明るさの境目)を探す。画面を使わない、純粋な計算。
//   色は使わない(白黒にした明るさだけ)。服の縁でなくても、はっきりした境目があれば、見つけてしまう。
import { BOXES } from "./guide.mjs";

export const COLLAR = {          // ★ すべて仮の値。実際の映像を見て、調整する
  width: 160,                    // 探す時は、横幅をこの画素数に縮める
  top: 0.05, bottom: 0.70,       // 探す範囲: あごから下へ、顔の高さの何倍
  widthK: 1.0,                   // 探す範囲の幅: 顔の幅の何倍
  gap: 2,                        // 境目の強さ = gap 画素上と、gap 画素下の、明るさの差
  maxEdge: 60,                   // 強さの上限(1か所だけ強い所に、引っぱられないように)
  maxStep: 3,                    // となりの列との、上下の差の上限(V字の襟にも沿えるように)
  stepCost: 0.5,                 // 線が上下するほど、少し不利にする
  minEdge: 6, minCover: 0.7,     // 線の上で、境目がはっきりしている列の割合
  minMean: 10,                   // 線の上の、境目の強さの平均
  bandFrom: 4, bandTo: 20,       // 線から、この画素だけ離れた「上の帯」と「下の帯」の明るさを比べる
  minContrast: 12,               // 上下の帯の、明るさの差の平均
  minSide: 6, minConsistent: 0.8, // 帯の差が minSide 以上ある列の割合(細かいまだら模様を除くため)
};

// 首の枠から、探す範囲(映像の画素)を決める。枠は、固定中なら固定した位置
export function collarArea(neck, opt = COLLAR) {
  if (!neck) return null;
  const fw = neck.w / BOXES.neck.widthK, fh = neck.h / BOXES.neck.heightK;
  const cx = neck.x + neck.w / 2, chin = neck.y + neck.h / 2 - BOXES.neck.downK * fh;
  return { x: cx - (fw * opt.widthK) / 2, y: chin + fh * opt.top, w: fw * opt.widthK, h: fh * (opt.bottom - opt.top) };
}

// 1つの向き(sign = 1: 下が暗い / -1: 下が明るい)で、いちばん強い、つながった線を探す
function bestPath(gray, w, h, sign, opt) {
  const g = opt.gap, y0 = g, y1 = h - 1 - g, rows = y1 - y0 + 1;
  const edge = (x, y) => Math.min(opt.maxEdge, Math.max(0, sign * (gray[(y - g) * w + x] - gray[(y + g) * w + x])));
  let prev = new Float64Array(rows), cur = new Float64Array(rows);
  const from = new Int8Array(w * rows);
  for (let r = 0; r < rows; r++) prev[r] = edge(0, y0 + r);
  for (let x = 1; x < w; x++) {
    for (let r = 0; r < rows; r++) {
      let best = -Infinity, step = 0;
      for (let d = -opt.maxStep; d <= opt.maxStep; d++) {
        const q = r + d;
        if (q < 0 || q >= rows) continue;
        const v = prev[q] - opt.stepCost * Math.abs(d);
        if (v > best) { best = v; step = d; }
      }
      cur[r] = best + edge(x, y0 + r);
      from[x * rows + r] = step;
    }
    [prev, cur] = [cur, prev];
  }
  let r = 0;
  for (let i = 1; i < rows; i++) if (prev[i] > prev[r]) r = i;
  const ys = new Array(w);
  for (let x = w - 1; x >= 0; x--) { ys[x] = y0 + r; if (x) r += from[x * rows + r]; }
  // 線の評価: はっきりしている列の割合、強さの平均、上の帯と下の帯の明るさの差
  let cover = 0, mean = 0, contrast = 0, same = 0, n = 0;
  for (let x = 0; x < w; x++) {
    const e = edge(x, ys[x]);
    mean += e; if (e >= opt.minEdge) cover++;
    let up = 0, down = 0, nu = 0, nd = 0;
    for (let k = opt.bandFrom; k <= opt.bandTo; k++) {
      if (ys[x] - k >= 0) { up += gray[(ys[x] - k) * w + x]; nu++; }
      if (ys[x] + k < h) { down += gray[(ys[x] + k) * w + x]; nd++; }
    }
    if (nu && nd) { const d = sign * (up / nu - down / nd); contrast += d; if (d >= opt.minSide) same++; n++; }
  }
  return { ys, cover: cover / w, mean: mean / w, contrast: n ? contrast / n : 0, consistent: same / w, sign };
}

// gray: 探す範囲の白黒画像(w × h)。ys: 列ごとの、線の高さ
export function findCollar(gray, w, h, opt = COLLAR) {
  const none = { found: false, ys: null, cover: 0, mean: 0, contrast: 0, consistent: 0, sign: 0 };
  if (w < 20 || h < 2 * opt.gap + 8) return none;
  const results = [1, -1].map((s) => bestPath(gray, w, h, s, opt));
  const ok = (p) => p.cover >= opt.minCover && p.mean >= opt.minMean && p.contrast >= opt.minContrast && p.consistent >= opt.minConsistent;
  const score = (p) => p.contrast * p.cover;
  const best = results.filter(ok).sort((a, b) => score(b) - score(a))[0];
  if (best) return { found: true, ...best };
  const near = results.sort((a, b) => score(b) - score(a))[0];
  return { ...none, cover: near.cover, mean: near.mean, contrast: near.contrast, consistent: near.consistent };
}

// 前の線と、なめらかにつなぐ(大きく変わった時は、そのまま移る)
export function smoothLine(prev, next, a = 0.5, jump = 6) {
  if (!next) return null;
  if (!prev || prev.length !== next.length) return next;
  const diff = next.map((y, i) => Math.abs(y - prev[i])).sort((p, q) => p - q);
  if (diff[diff.length >> 1] > jump) return next;
  return next.map((y, i) => prev[i] + (y - prev[i]) * a);
}
