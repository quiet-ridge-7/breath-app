// guide.mjs — 「首のあたり」の範囲の計算、点の強さの分け方、案内の文。画面を使わない、純粋な計算。
export const FACE = { forehead: 10, chin: 152, sideA: 234, sideB: 454 };   // MediaPipe の顔の点の番号
export const AREA = { heightK: 1.1, widthK: 1.1, gapK: 0.02 };              // ★仮の値: 顔の高さ・幅の何倍か。gapK = あごからの、すき間
export const STRENGTH = { strong: 4, mid: 1.5 };                            // ★仮の値: 模様の強さの区切り
export const SLIDER = { weakest: 0.1, strongest: 5 };                       // つまみの両端(拾う点の、強さの下限)
export const MIN_POINTS = 10;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 顔の点(0〜1 の座標)から、首のあたりの範囲(映像の画素)を求める。顔の傾きの方向へ、下に置く。
// visible: 範囲のうち、画面の中に入っている割合
export function neckArea(lm, vw, vh, opt = AREA) {
  const need = Object.values(FACE);
  if (!lm || need.some((i) => !lm[i])) return null;
  const P = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh });
  const top = P(FACE.forehead), chin = P(FACE.chin), fh = dist(top, chin), fw = dist(P(FACE.sideA), P(FACE.sideB));
  if (!(fh > 20 && fw > 20)) return null;
  const ux = (chin.x - top.x) / fh, uy = (chin.y - top.y) / fh;   // 顔の「下」の向き
  const w = fw * opt.widthK, h = fh * opt.heightK, d = fh * opt.gapK + h / 2;
  const x = chin.x + ux * d - w / 2, y = chin.y + uy * d - h / 2;
  const inW = Math.max(0, Math.min(vw, x + w) - Math.max(0, x)), inH = Math.max(0, Math.min(vh, y + h) - Math.max(0, y));
  return { x, y, w, h, visible: (inW * inH) / (w * h) };
}

// 画面の中の部分を、整数の四角にする。小さすぎる時は null
export function toBox(area, vw, vh, min = 40) {
  if (!area) return null;
  const x = Math.max(0, Math.round(area.x)), y = Math.max(0, Math.round(area.y));
  const w = Math.min(vw, Math.round(area.x + area.w)) - x, h = Math.min(vh, Math.round(area.y + area.h)) - y;
  return w >= min && h >= min ? { x, y, w, h } : null;
}

// 範囲の動きを、なめらかにする(大きく飛んだ時は、そのまま移る)
export function smoothArea(prev, next, a = 0.35) {
  if (!next) return null;
  if (!prev || areaMoved(prev, next, 0.4)) return next;
  const mix = (k) => prev[k] + (next[k] - prev[k]) * a;
  return { x: mix("x"), y: mix("y"), w: mix("w"), h: mix("h"), visible: next.visible };
}

// 点を選び直すほど、範囲が動いたか(中心のずれ、または大きさの変化が、割合 limit を超える)
export function areaMoved(a, b, limit = 0.15) {
  const shift = Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2));
  return shift > a.w * limit || Math.abs(b.w - a.w) > a.w * limit || Math.abs(b.h - a.h) > a.h * limit;
}

export const strengthOf = (score) => (score >= STRENGTH.strong ? "strong" : score >= STRENGTH.mid ? "mid" : "weak");

export function countPoints(points) {
  const c = { total: points.length, strong: 0, mid: 0, weak: 0, lost: 0 };
  for (const p of points) { if (p.ok) c[strengthOf(p.score)]++; else c.lost++; }
  return c;
}

// つまみ(0〜100。右ほど、弱い点まで拾う) → 強さの下限
export function minScoreFromSlider(v) {
  const t = Math.min(100, Math.max(0, v)) / 100, a = Math.log10(SLIDER.strongest), b = Math.log10(SLIDER.weakest);
  return Math.pow(10, a + (b - a) * t);
}
export function sliderFromMinScore(score) {
  const a = Math.log10(SLIDER.strongest), b = Math.log10(SLIDER.weakest);
  return Math.round(((Math.log10(score) - a) / (b - a)) * 100);
}

// 案内の文(いちばん大事なものを1つ)
export function guideText({ modelReady, hasFace, area, counts, paused }) {
  if (paused) return "止めています。「再開」で、続けます";
  if (!modelReady) return "顔の部品を準備しています";
  if (!hasFace) return "顔が見つかりません。顔から鎖骨まで映るように、はなれて、正面を向いてください";
  if (!area || area.visible < 0.7) return "首の下が画面の外です。少し下を映すか、はなれてください";
  if (!counts || counts.total < MIN_POINTS) return "点が少ないです。横から光を当てるか、つまみを右へ動かしてください";
  return "首のあたりに、点が " + counts.total + " 個あります";
}
