// collar.mjs — 首の下から「襟の線」(上が肌の色で、下がそうでない、左右につながる境目)を探す。画面を使わない、純粋な計算。
//   肌の色の見本は、顔(頬と額)から取る。下も肌の色の時だけ、明るさの境目で代わりに探す。
import { BOXES } from "./guide.mjs";
import { blur } from "./track.mjs";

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

export const SKIN = {            // ★ すべて仮の値
  minSum: 60,                    // 赤+緑+青がこれより暗い画素は、色が分からないので、肌としない
  minChroma: 0.03,               // 見本の色味が灰色にこれより近い時は、色で区別できないので、見本にしない
  tolMin: 0.025, tolMax: 0.05, tolK: 3,   // 見本との色味の差の許容(見本のばらつきの tolK 倍。範囲は tolMin〜tolMax)
  edgeGain: 50, lightGain: 0.3,  // 線を探す時の重み: 肌色の切れ目を主に、明るさの境目を少し加える
  bandFrom: 3, bandTo: 14,       // 線の上下の、肌の割合を調べる帯
  minAbove: 0.6, maxBelow: 0.3,  // 上の肌の割合の下限、下の肌の割合の上限
  minDiff: 0.4, minConsistent: 0.7,       // 上下の差が minDiff 以上ある列の割合の下限
  lowerFrom: 0.65, lowerSkin: 0.7,        // 探す範囲の下の方(ここより下)の肌の割合がこれ以上なら、「下も肌の色」
};

const median = (a) => { const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// 肌の色の見本: 顔の何か所かの画素(RGBA の配列の並び)から、色味(明るさを除いた赤と緑の割合)の中央値を取る
export function skinReference(patches, opt = SKIN) {
  const rs = [], gs = [];
  for (const d of patches) {
    for (let p = 0; p + 2 < d.length; p += 4) {
      const sum = d[p] + d[p + 1] + d[p + 2];
      if (sum >= opt.minSum && sum <= 720) { rs.push(d[p] / sum); gs.push(d[p + 1] / sum); }
    }
  }
  if (rs.length < 20) return null;
  const r = median(rs), g = median(gs);
  if (Math.hypot(r - 1 / 3, g - 1 / 3) < opt.minChroma) return null;
  const spread = median(rs.map((v, i) => Math.hypot(v - r, gs[i] - g)));
  return { r, g, tol: Math.min(opt.tolMax, Math.max(opt.tolMin, spread * opt.tolK)) };
}

// 画素ごとに、肌の色なら 1、違えば 0(まわりと少しならす)
export function skinMap(rgba, w, h, ref, opt = SKIN) {
  const m = new Float32Array(w * h);
  for (let i = 0, p = 0; i < m.length; i++, p += 4) {
    const sum = rgba[p] + rgba[p + 1] + rgba[p + 2];
    if (sum >= opt.minSum && Math.hypot(rgba[p] / sum - ref.r, rgba[p + 1] / sum - ref.g) <= ref.tol) m[i] = 1;
  }
  return blur(m, w, h);
}

// 首の枠から、探す範囲(映像の画素)を決める。枠は、固定中なら固定した位置
export function collarArea(neck, opt = COLLAR) {
  if (!neck) return null;
  const fw = neck.w / BOXES.neck.widthK, fh = neck.h / BOXES.neck.heightK;
  const cx = neck.x + neck.w / 2, chin = neck.y + neck.h / 2 - BOXES.neck.downK * fh;
  return { x: cx - (fw * opt.widthK) / 2, y: chin + fh * opt.top, w: fw * opt.widthK, h: fh * (opt.bottom - opt.top) };
}

// 列ごとの高さをつないで、境目の強さ edge(x, y) の合計がいちばん大きい線を求める(y は y0〜y1)
function dpPath(w, y0, y1, edge, opt) {
  const rows = y1 - y0 + 1;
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
  return ys;
}

// 1つの向き(sign = 1: 下が暗い / -1: 下が明るい)で、明るさの境目の、いちばん強い、つながった線を探す
function bestPath(gray, w, h, sign, opt) {
  const g = opt.gap;
  const edge = (x, y) => Math.min(opt.maxEdge, Math.max(0, sign * (gray[(y - g) * w + x] - gray[(y + g) * w + x])));
  const ys = dpPath(w, g, h - 1 - g, edge, opt);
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
  return { ...none, cover: near.cover, mean: near.mean, contrast: near.contrast, consistent: near.consistent, nearYs: near.ys };   // nearYs: 条件に合わないが、いちばん有力な候補
}

// 線の上の帯と下の帯の、肌の割合。consistent: 上下の差がはっきりしている列の割合
export function skinAround(skin, w, h, ys, opt = SKIN) {
  let above = 0, below = 0, na = 0, nb = 0, same = 0, n = 0;
  for (let x = 0; x < w; x++) {
    let u = 0, d = 0, nu = 0, nd = 0;
    for (let k = opt.bandFrom; k <= opt.bandTo; k++) {
      if (ys[x] - k >= 0) { u += skin[(ys[x] - k) * w + x]; nu++; }
      if (ys[x] + k < h) { d += skin[(ys[x] + k) * w + x]; nd++; }
    }
    above += u; na += nu; below += d; nb += nd;
    if (nu && nd) { n++; if (u / nu - d / nd >= opt.minDiff) same++; }
  }
  return { above: na ? above / na : 0, below: nb ? below / nb : 0, consistent: n ? same / w : 0 };
}

// 肌の色も使って、襟の線を探す。skin: skinMap の結果(見本が無い時は null)
//   条件に合う線が無くても、いちばん有力な候補を返す(sure = false。why に、足りない条件)
//   mode: "skin" = 上が肌・下が違う線 / "similar" = 下も肌の色なので、明るさだけで判定 / "noref" = 見本が無いので、明るさだけ / "guess" = 参考
export function findCollarWithSkin(gray, skin, w, h, opt = COLLAR, sk = SKIN) {
  const none = { found: false, sure: false, ys: null, mode: null, above: null, below: null, why: [] };
  if (w < 20 || h < 2 * opt.gap + 8) return none;
  const result = (ys, mode, why = []) => {
    const a = skin ? skinAround(skin, w, h, ys, sk) : { above: null, below: null };
    return { found: true, sure: mode !== "guess", ys, mode, above: a.above, below: a.below, why };
  };
  if (!skin) {
    const res = findCollar(gray, w, h, opt);
    return res.found ? result(res.ys, "noref") : result(res.nearYs, "guess", ["肌の色の見本が取れない", "明るさの境目が弱い"]);
  }
  const g = opt.gap;
  const edge = (x, y) => sk.edgeGain * Math.max(0, skin[(y - g) * w + x] - skin[(y + g) * w + x]) + sk.lightGain * Math.min(opt.maxEdge, Math.abs(gray[(y - g) * w + x] - gray[(y + g) * w + x]));
  const ys = dpPath(w, g, h - 1 - g, edge, opt), a = skinAround(skin, w, h, ys, sk);
  if (a.above >= sk.minAbove && a.below <= sk.maxBelow && a.consistent >= sk.minConsistent) return result(ys, "skin");
  let low = 0, n = 0;
  for (let i = Math.floor(h * sk.lowerFrom) * w; i < w * h; i++, n++) low += skin[i];
  if (n && low / n >= sk.lowerSkin) {
    const res = findCollar(gray, w, h, opt);
    return res.found ? result(res.ys, "similar") : result(res.nearYs, "guess", ["下も肌の色", "明るさの境目が弱い"]);
  }
  const pct = (v) => Math.round(v * 100) + "%", why = [];
  if (a.above < sk.minAbove) why.push("線の上の肌が少ない(" + pct(sk.minAbove) + "以上が必要)");
  if (a.below > sk.maxBelow) why.push("下にも肌の色がある(" + pct(sk.maxBelow) + "以下が必要)");
  if (a.consistent < sk.minConsistent) why.push("上下の差が、左右でそろわない(" + pct(a.consistent) + "。" + pct(sk.minConsistent) + "以上が必要)");
  return result(ys, "guess", why);
}

// 襟の線の状態を、画面に出す文にする
export function collarText(c) {
  if (!c) return "襟の線: 探せません(顔が見つからないか、範囲が画面の外です)";
  const ratio = c.above === null ? "" : "線の上の肌 " + Math.round(c.above * 100) + "% / 下の肌 " + Math.round(c.below * 100) + "%";
  if (c.mode === "skin") return "襟の線: 実線(" + ratio + ")";
  if (c.mode === "similar") return "襟の線: 実線。下も肌の色なので、明るさだけで判定(服が肌に近い色か、肌が広く出ています。" + ratio + ")";
  if (c.mode === "noref") return "襟の線: 実線。肌の色の見本が取れないので、明るさだけで判定";
  return "襟の線: 参考(点線。条件に合っていません)" + (ratio ? "\n" + ratio : "") + "\n理由: " + c.why.join("、");
}

// 枠の「肌の割合」= 襟の線より上にある面積 ÷ 枠の面積(色は使わない)。
//   line: 線の点 [{ x, y }](x の小さい順)。線の横の範囲の外は、端の高さを使う。線が無ければ null
export function shareAbove(area, line, steps = 60) {
  if (!area || !line?.length) return null;
  let j = 0, sum = 0;
  for (let i = 0; i < steps; i++) {
    const x = area.x + ((i + 0.5) * area.w) / steps;
    while (j < line.length - 2 && line[j + 1].x < x) j++;
    const a = line[j], b = line[Math.min(j + 1, line.length - 1)];
    const t = b.x > a.x ? Math.min(1, Math.max(0, (x - a.x) / (b.x - a.x))) : 0;
    sum += Math.min(1, Math.max(0, (a.y + (b.y - a.y) * t - area.y) / area.h));
  }
  return sum / steps;
}

// 肌の割合の文。sure が false(点線)の時は「参考」を付ける
export const shareText = (share, sure) => (share === null ? "—" : Math.round(share * 100) + "%" + (sure ? "" : "(参考)"));

// 前の線と、なめらかにつなぐ(大きく変わった時は、そのまま移る)
export function smoothLine(prev, next, a = 0.5, jump = 6) {
  if (!next) return null;
  if (!prev || prev.length !== next.length) return next;
  const diff = next.map((y, i) => Math.abs(y - prev[i])).sort((p, q) => p - q);
  if (diff[diff.length >> 1] > jump) return next;
  return next.map((y, i) => prev[i] + (y - prev[i]) * a);
}
