// guide.mjs — 首の枠・胸骨上窩の枠・「首のあたり」の範囲の計算、点の強さの分け方、案内の文。画面を使わない、純粋な計算。
export const FACE = { forehead: 10, chin: 152, sideA: 234, sideB: 454 };   // MediaPipe の顔の点の番号
export const AREA = { heightK: 1.1, widthK: 1.1, gapK: 0.02 };              // ★仮の値: 顔の高さ・幅の何倍か。gapK = あごからの、すき間
// ★仮の値: 2つの枠。downK = あごから中心まで(顔の高さの何倍)、widthK = 顔の幅の何倍、heightK = 顔の高さの何倍
// 本人が画面に描いた枠(1枚の画像)から読み取った値。胸骨上窩は、その後の本人の確認で、枠の高さの 1/4 だけ下げた(0.19 → 0.235)。姿勢で変わるので、仮の値。2つの枠は少し重なる
export const BOXES = { neck: { downK: 0.07, widthK: 0.57, heightK: 0.17 }, notch: { downK: 0.235, widthK: 0.25, heightK: 0.18 } };
export const NAMES = { neck: "首の枠", notch: "胸骨上窩の枠", wide: "首のあたり全体" };
export const MIN_BOX_POINTS = 5;
export const STRENGTH = { strong: 4, mid: 1.5 };                            // ★仮の値: 模様の強さの区切り
export const SLIDER = { weakest: 0.1, strongest: 5 };                       // つまみの両端(拾う点の、強さの下限)
export const MIN_POINTS = 10;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 顔の点(0〜1 の座標)から、あごの位置、顔の「下」の向き、顔の高さと幅(画素)
export function faceFrame(lm, vw, vh) {
  const need = Object.values(FACE);
  if (!lm || need.some((i) => !lm[i])) return null;
  const P = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh });
  const top = P(FACE.forehead), chin = P(FACE.chin), fh = dist(top, chin), fw = dist(P(FACE.sideA), P(FACE.sideB));
  if (!(fh > 20 && fw > 20)) return null;
  return { chin, ux: (chin.x - top.x) / fh, uy: (chin.y - top.y) / fh, fh, fw };
}

// あごから、顔の下の向きへ d 画素の所を中心にした、幅 w・高さ h の範囲。visible: 画面の中に入っている割合
function areaAt(f, d, w, h, vw, vh) {
  const x = f.chin.x + f.ux * d - w / 2, y = f.chin.y + f.uy * d - h / 2;
  const inW = Math.max(0, Math.min(vw, x + w) - Math.max(0, x)), inH = Math.max(0, Math.min(vh, y + h) - Math.max(0, y));
  return { x, y, w, h, visible: (inW * inH) / (w * h) };
}

// 首のあたりの広い範囲(S1)。顔の傾きの方向へ、下に置く
export function neckArea(lm, vw, vh, opt = AREA) {
  const f = faceFrame(lm, vw, vh);
  if (!f) return null;
  const h = f.fh * opt.heightK;
  return areaAt(f, f.fh * opt.gapK + h / 2, f.fw * opt.widthK, h, vw, vh);
}

// 首の枠と、胸骨上窩の枠(S2)。顔が分からなければ null
export function twoBoxes(lm, vw, vh, spec = BOXES) {
  const f = faceFrame(lm, vw, vh);
  if (!f) return null;
  const make = (s) => areaAt(f, f.fh * s.downK, f.fw * s.widthK, f.fh * s.heightK, vw, vh);
  return { neck: make(spec.neck), notch: make(spec.notch) };
}

// 四角を、まわりに pad 画素だけ広げる(画面の中で)。点を、枠のふちの近くでも選べるように
export function inflate(box, pad, vw, vh) {
  const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
  return { x, y, w: Math.min(vw, box.x + box.w + pad) - x, h: Math.min(vh, box.y + box.h + pad) - y };
}

// 画面の中の部分を、整数の四角にする。小さすぎる時は null
export function toBox(area, vw, vh, min = 24) {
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

// ---- 枠の固定(S3) ----
// ★仮の値。動きの大きさは「首の枠の幅」を1として測る(顔が近くても遠くても、同じ割合)
export const LOCK = { holdMs: 500, stillK: 0.08, releaseK: 0.25, releaseMs: 300, lostMs: 1000 };
export const newLock = () => ({ locked: false, fixed: null, anchor: null, since: null, awaySince: null });

// 2つの枠が、基準から、どれだけ動いたか(中心のずれと、幅の変化の、大きいほう)
export function boxesShift(base, now) {
  let worst = 0;
  for (const k of ["neck", "notch"]) {
    const a = base[k], b = now[k];
    worst = Math.max(worst, Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2)), Math.abs(a.w - b.w));
  }
  return worst / base.neck.w;
}

// areas: いまの2つの枠 { neck, notch }(固定できない時や、顔が無い時は null)
export function stepLock(prev, areas, now, opt = LOCK) {
  if (prev.locked) {
    const away = !areas || boxesShift(prev.fixed, areas) > opt.releaseK;
    if (!away) return prev.awaySince === null ? prev : { ...prev, awaySince: null };
    const awaySince = prev.awaySince ?? now;
    if (now - awaySince < (areas ? opt.releaseMs : opt.lostMs)) return { ...prev, awaySince };
    return { ...newLock(), anchor: areas, since: areas ? now : null };   // 解除
  }
  if (!areas) return newLock();
  if (!prev.anchor || boxesShift(prev.anchor, areas) > opt.stillK) return { ...newLock(), anchor: areas, since: now };
  if (now - prev.since < opt.holdMs) return prev;
  return { ...prev, locked: true, fixed: { neck: { ...areas.neck }, notch: { ...areas.notch } } };
}

// 案内の文(いちばん大事なものを1つ)。regions: [{ key, area, box, counts }]
// faceOnly: 首と胸骨上窩の枠を使わない時(肩や顔だけで測る時)
export function guideText({ modelReady, hasFace, regions, paused, locked = false, faceOnly = false }) {
  if (paused) return "止めています。「再開」で、続けます";
  if (!modelReady) return "顔の部品を準備しています";
  if (locked && faceOnly) return "位置を固定しました。大きく動くと、解除します";
  if (locked) return "枠を固定しました。大きく動くと、解除します";
  if (!hasFace && faceOnly) return "顔が見つかりません。測る位置が映るように、正面を向いてください";
  if (!hasFace) return "顔が見つかりません。顔から鎖骨まで映るように、はなれて、正面を向いてください";
  if (faceOnly) return "0.5秒ほど動かないでいると、位置を固定します";
  if (!regions?.length) return "枠の位置を計算しています";
  const out = regions.find((r) => !r.area || r.area.visible < 0.7);
  if (out) return NAMES[out.key] + "が画面の外です。少し下を映すか、はなれてください";
  const small = regions.find((r) => !r.box);
  if (small) return NAMES[small.key] + "が小さすぎます。もう少し近づいてください";
  const few = regions.find((r) => !r.counts || r.counts.total < (r.key === "wide" ? MIN_POINTS : MIN_BOX_POINTS));
  if (few) return NAMES[few.key] + "の点が少ないです。横から光を当てるか、つまみを右へ動かしてください";
  if (regions[0].key === "wide") return "首のあたりに、点が " + regions[0].counts.total + " 個あります";
  if (regions.length === 1) return NAMES[regions[0].key] + "を表示しています。0.5秒ほど動かないでいると、固定します";
  return "2つの枠を表示しています。0.5秒ほど動かないでいると、固定します";
}

// ---- 頭の位置の目安(首の下の胸骨上窩まで映るように)----
// 目安の顔(おでこ〜あご)の大きさと位置。画面の高さに対する割合。あごを画面のほぼ真ん中に置くと、胸骨上窩と、その下の肩のあたりが、画面の下に残る
export const HEAD = { chinK: 0.5, heightK: 0.33, widthK: 0.75, nearK: 1.3, farK: 0.7, lowK: 0.12, sideK: 0.25 };   // ★仮の値

// 画面に描く、頭の形(だ円)。あご・おでこの位置から決める
export function headGuide(vw, vh, opt = HEAD) {
  const fh = vh * opt.heightK, fw = fh * opt.widthK, chinY = vh * opt.chinK;
  return { cx: vw / 2, cy: chinY - fh / 2, rx: fw / 2, ry: fh / 2, chinY, fh };
}

// 顔が、目安から大きくずれている時の案内の文(ずれていなければ null)
export function headHint(lm, vw, vh, opt = HEAD) {
  const f = faceFrame(lm, vw, vh);
  if (!f) return null;
  const g = headGuide(vw, vh, opt);
  if (f.chin.y > g.chinY + vh * opt.lowK) return "顔が画面の下に寄っています。首の下まで映るよう、カメラを少し下へ向けてください";
  if (f.fh > g.fh * opt.nearK) return "顔が近すぎます。点線の頭に合わせて、少しはなれてください";
  if (Math.abs(f.chin.x - vw / 2) > vw * opt.sideK) return "顔が横に寄っています。点線の頭に合わせて、画面の真ん中に来てください";
  if (f.fh < g.fh * opt.farK) return "顔が遠すぎます。点線の頭に合わせて、少し近づいてください";
  return null;
}
