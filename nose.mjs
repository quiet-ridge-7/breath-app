// nose.mjs — 鼻翼(小鼻)の、外側への動きを追う。画面を使わない、純粋な計算。
//   顔の部品の点で、左右の鼻翼の場所を決め、映像の模様を追う(部品の点そのものは、ふるえるので、動きの計算には使わない)。
//   頭の動きは、鼻すじと、鼻の横の頬の点(基準)から求めて、引く。残った「外へ広がる・戻る」動きを、呼吸の計算に渡す。
import { TR, createTracker } from "./track.mjs";
export const NOSE = {        // ★ すべて仮の値。長さは「左右の鼻翼の間」を1とする
  right: [48, 64, 115, 129], left: [278, 294, 344, 358],   // 本人の右と左の鼻翼のまわりの、顔の点
  bridge: [6, 197, 195, 5],      // 鼻すじ(基準)
  cheeks: [36, 101, 266, 330],   // 鼻の横の頬(基準)
  alaR: 0.3, refR: 0.35,         // 鼻翼と基準の、円の半径
  gap: 0.45,                     // 基準の点は、鼻翼の中心から、これより離す
  minWidth: 16,                  // 左右の鼻翼の間がこれより狭い(画素)と、測らない
  halfK: 0.2, halfMin: 5, halfMax: 10,   // 追う窓の大きさ
  alaScore: 0.6, refScore: 0.2,  // 模様の強さの下限。鼻すじと頬は模様が薄いので、低くする
  minAla: 5, minRef: 6,          // 点がこれより少ないと、測らない
  outlier: 3, outlierPx: 0.3,    // 基準の点のうち、ほかと合わない点を除く(中央値の倍数と、画素の下限)
};
const PAD = 14;   // 切り出す範囲の余裕(画素)
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// 顔の点から、鼻翼の円、基準の円、切り出す四角を決める(映像の画素)。顔が小さい時や、画面からはみ出す時は null
export function noseRegion(lm, vw, vh, opt = NOSE) {
  const need = [...opt.right, ...opt.left, ...opt.bridge, ...opt.cheeks];
  if (!lm || need.some((i) => !lm[i])) return null;
  const at = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh });
  const center = (list) => { const p = list.map(at); return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length }; };
  const right = center(opt.right), left = center(opt.left), width = dist(right, left);
  if (!(width >= opt.minWidth)) return null;
  const r = opt.alaR * width, rr = opt.refR * width, refs = [...opt.bridge, ...opt.cheeks].map((i) => ({ ...at(i), r: rr }));
  const all = [{ ...right, r }, { ...left, r }, ...refs];
  const x0 = Math.floor(Math.min(...all.map((c) => c.x - c.r)) - PAD), y0 = Math.floor(Math.min(...all.map((c) => c.y - c.r)) - PAD);
  const x1 = Math.ceil(Math.max(...all.map((c) => c.x + c.r)) + PAD), y1 = Math.ceil(Math.max(...all.map((c) => c.y + c.r)) + PAD);
  if (x0 < 0 || y0 < 0 || x1 > vw || y1 > vh) return null;
  return { right: { ...right, r }, left: { ...left, r }, refs, width, axis: { x: (left.x - right.x) / width, y: (left.y - right.y) / width }, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

// 基準の点の動きを、移動・回転・大きさの変化(a, b, tx, ty)で表す。list: [{ x, y, dx, dy }]
//   動きの後の位置 = (x + a x - b y + tx, y + b x + a y + ty)。x, y は o からの位置
function similarity(list) {
  const n = list.length, m = (k) => list.reduce((s, p) => s + p[k], 0) / n, o = { x: m("x"), y: m("y") }, tx = m("dx"), ty = m("dy");
  let a = 0, b = 0, ss = 0;
  for (const p of list) { const x = p.x - o.x, y = p.y - o.y; a += x * p.dx + y * p.dy; b += x * p.dy - y * p.dx; ss += x * x + y * y; }
  if (ss > 1e-6) { a /= ss; b /= ss; }
  return (x, y) => ({ dx: a * (x - o.x) - b * (y - o.y) + tx, dy: b * (x - o.x) + a * (y - o.y) + ty });
}
const median = (a) => { const s = [...a].sort((p, q) => p - q), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
export function headMotion(list, opt = NOSE) {
  if (list.length < opt.minRef) return null;
  const fit = similarity(list), err = list.map((p) => { const q = fit(p.x, p.y); return Math.hypot(q.dx - p.dx, q.dy - p.dy); });
  const limit = Math.max(opt.outlierPx, opt.outlier * median(err)), keep = list.filter((_, i) => err[i] <= limit);
  return keep.length === list.length || keep.length < opt.minRef ? fit : similarity(keep);
}

// 1回の測定の間、同じ点を追う。region: noseRegion の結果。gray: 最初のコマの region.box の明るさ
// update の返り値の out は「頭の動きを引いた後の、外側への動き」(画素。広がる向きが正)
export function createNoseTracker(region, gray, opt = NOSE) {
  const { box, width, axis } = region, half = Math.max(opt.halfMin, Math.min(opt.halfMax, Math.round(opt.halfK * width)));
  const base = { ...TR, half, margin: 9, grid: 24, minDist: 3 };
  const within = (c, x, y) => Math.hypot(box.x + x - c.x, box.y + y - c.y) <= c.r;
  const far = (c, x, y) => Math.hypot(box.x + x - c.x, box.y + y - c.y) > opt.gap * width;
  const ala = createTracker(gray, box.w, box.h, { ...base, maxPoints: 40, minScore: opt.alaScore, accept: (x, y) => within(region.right, x, y) || within(region.left, x, y) });
  const ref = createTracker(gray, box.w, box.h, { ...base, maxPoints: 60, minDist: 5, minScore: opt.refScore, accept: (x, y) => far(region.right, x, y) && far(region.left, x, y) && region.refs.some((c) => within(c, x, y)) });
  const mid = { x: (region.right.x + region.left.x) / 2 - box.x, y: (region.right.y + region.left.y) / 2 - box.y };
  const alaAt = ala.positions().map((p) => ({ x: p.x, y: p.y, sign: (p.x - mid.x) * axis.x + (p.y - mid.y) * axis.y >= 0 ? 1 : -1 })), refAt = ref.positions();
  const last = new Float32Array(ala.count);
  function update(frame) {
    const a = ala.update(frame), r = ref.update(frame);
    const head = headMotion(refAt.map((p, i) => ({ x: p.x, y: p.y, dx: r.x[i], dy: r.y[i], ok: r.ok[i] })).filter((p) => p.ok), opt);
    const ok = new Uint8Array(ala.count);
    alaAt.forEach((p, i) => {
      if (!head || !a.ok[i]) return;
      const h = head(p.x, p.y);
      last[i] = p.sign * ((a.x[i] - h.dx) * axis.x + (a.y[i] - h.dy) * axis.y); ok[i] = 1;
    });
    const jumped = a.jumped || r.jumped, mostlyLost = a.mostlyLost || r.mostlyLost || !head;
    return { out: last.slice(), ok, jumped, mostlyLost, moved: jumped || mostlyLost, step: Math.max(a.step, r.step), lostShare: head ? Math.max(a.lostShare, r.lostShare) : 1 };
  }
  // 画面に描く点(映像の画素)
  const positions = () => [...ala.positions().map((p) => ({ ...p, ref: false })), ...ref.positions().map((p) => ({ ...p, ref: true }))].map((p) => ({ x: box.x + p.x, y: box.y + p.y, ok: p.ok, ref: p.ref }));
  return { count: ala.count, refs: ref.count, usable: ala.count >= opt.minAla && ref.count >= opt.minRef, update, positions };
}

// ---- 鼻すじから鼻先の、上下の動き ----
//   鼻すじは形が変わらないので、見ているのは「呼吸に合わせた、頭の小さな上下」。頭の動きは引かない。
//   参考として、鼻先と鼻すじの上の方の、上下の差(うなずきの動き)も出す。
export const BRIDGE = {      // ★ すべて仮の値。長さは「左右の鼻翼の間」を1とする
  upper: [6, 197], middle: [195, 5], tip: [4],   // 鼻すじの上の方、中ほど、鼻先の、顔の点
  r: 0.35, minWidth: 16, minScore: 0.2, maxPoints: 60,
  minPoints: 5,                  // 点がこれより少ないと、測らない
  minPart: 4,                    // 上の方と鼻先の点が、それぞれこれより少ないと、差は出さない
};

// 追う範囲(円の集まり)と、切り出す四角(映像の画素)。顔が小さい時や、画面からはみ出す時は null
export function bridgeRegion(lm, vw, vh, opt = BRIDGE) {
  const parts = ["upper", "middle", "tip"], ids = [...parts.flatMap((k) => opt[k]), ...NOSE.right, ...NOSE.left];
  if (!lm || ids.some((i) => !lm[i])) return null;
  const at = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh });
  const center = (list) => { const p = list.map(at); return { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length }; };
  const width = dist(center(NOSE.right), center(NOSE.left));
  if (!(width >= opt.minWidth)) return null;
  const circles = parts.flatMap((part) => opt[part].map((i) => ({ ...at(i), r: opt.r * width, part })));
  const x0 = Math.floor(Math.min(...circles.map((c) => c.x - c.r)) - PAD), y0 = Math.floor(Math.min(...circles.map((c) => c.y - c.r)) - PAD);
  const x1 = Math.ceil(Math.max(...circles.map((c) => c.x + c.r)) + PAD), y1 = Math.ceil(Math.max(...circles.map((c) => c.y + c.r)) + PAD);
  if (x0 < 0 || y0 < 0 || x1 > vw || y1 > vh) return null;
  return { circles, width, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

// update の返り値の y は「最初のコマからの、上下のずれ」(画素。下が正)。nod は、鼻先の点ごとの、上の方との差(nodOk: 使えるか)
export function createBridgeTracker(region, gray, opt = BRIDGE) {
  const { box, width, circles } = region, half = Math.max(NOSE.halfMin, Math.min(NOSE.halfMax, Math.round(NOSE.halfK * width)));
  const gap = (c, x, y) => Math.hypot(box.x + x - c.x, box.y + y - c.y);
  const tracker = createTracker(gray, box.w, box.h, { ...TR, half, margin: 9, grid: 24, minDist: 4, maxPoints: opt.maxPoints, minScore: opt.minScore, accept: (x, y) => circles.some((c) => gap(c, x, y) <= c.r) });
  // 点は、いちばん近い円の部分に入れる
  const part = tracker.positions().map((p) => circles.reduce((a, b) => (gap(b, p.x, p.y) < gap(a, p.x, p.y) ? b : a)).part);
  const pick = (name) => part.map((p, i) => (p === name ? i : -1)).filter((i) => i >= 0), upper = pick("upper"), tip = pick("tip");
  const nodUsable = upper.length >= opt.minPart && tip.length >= opt.minPart, last = new Float32Array(tip.length);
  function update(frame) {
    const r = tracker.update(frame), base = upper.filter((i) => r.ok[i]).map((i) => r.y[i]), nodOk = new Uint8Array(tip.length);
    if (base.length >= opt.minPart) { const m = median(base); tip.forEach((i, k) => { if (r.ok[i]) { last[k] = r.y[i] - m; nodOk[k] = 1; } }); }
    return { y: r.y, ok: r.ok, nod: last.slice(), nodOk, jumped: r.jumped, mostlyLost: r.mostlyLost, moved: r.moved, step: r.step, lostShare: r.lostShare };
  }
  const positions = () => tracker.positions().map((p) => ({ x: box.x + p.x, y: box.y + p.y, ok: p.ok, ref: false }));
  return { count: tracker.count, usable: tracker.count >= opt.minPoints, nodUsable, update, positions };
}
