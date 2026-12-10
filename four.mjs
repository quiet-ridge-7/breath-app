// four.mjs — 顔の4点(額、あご、顔の右端、左端)の動きを追う。画面を使わない、純粋な計算。
//   顔の部品の点そのものはふるえるので、点のすぐ内側の、映像の模様を追う(点の真上は、髪や背景が混ざるため)。
//   4点は頭と一緒に動くので、見ているのは、呼吸に合わせた頭の小さな動き(上下と左右)。
import { FACE } from "./guide.mjs";
import { TR, createTracker } from "./track.mjs";
export const FOUR = {        // ★ すべて仮の値。長さは「顔の幅」を1とする
  inward: 0.1,               // 点から、顔の中心へ寄せる長さ
  r: 0.08,                   // 追う円の半径
  minWidth: 60,              // 顔の幅がこれより狭い(画素)と、測らない
  minScore: 0.2, perSpot: 12, minSpot: 3,   // 1か所で追う模様の点の数。minSpot より少ない所は使わない
  minSpots: 2,               // 使える所がこれより少ないと、測らない(1か所だけ選んだ時は、1か所でよい)
};
export const SPOTS = [["top", "額"], ["chin", "あご"], ["right", "右"], ["left", "左"]];   // 右と左は、本人の右と左
const IDS = { top: FACE.forehead, chin: FACE.chin, right: FACE.sideA, left: FACE.sideB };
const PAD = 14;

// 選んだ点(keys)の円と、切り出す四角。顔が小さい時や、画面からはみ出す時は null
export function fourRegion(lm, vw, vh, opt = FOUR, keys = Object.keys(IDS)) {
  if (!lm || !keys.length || Object.values(IDS).some((i) => !lm[i])) return null;
  const at = (i) => ({ x: lm[i].x * vw, y: lm[i].y * vh }), p = Object.fromEntries(Object.entries(IDS).map(([k, i]) => [k, at(i)]));
  const width = Math.hypot(p.left.x - p.right.x, p.left.y - p.right.y);
  if (!(width >= opt.minWidth)) return null;
  const c = { x: (p.top.x + p.chin.x) / 2, y: (p.top.y + p.chin.y) / 2 }, r = opt.r * width;
  const circles = SPOTS.filter(([key]) => keys.includes(key)).map(([key]) => { const dx = c.x - p[key].x, dy = c.y - p[key].y, k = (opt.inward * width) / (Math.hypot(dx, dy) || 1); return { key, x: p[key].x + dx * k, y: p[key].y + dy * k, r }; });
  const x0 = Math.floor(Math.min(...circles.map((q) => q.x)) - r - PAD), y0 = Math.floor(Math.min(...circles.map((q) => q.y)) - r - PAD);
  const x1 = Math.ceil(Math.max(...circles.map((q) => q.x)) + r + PAD), y1 = Math.ceil(Math.max(...circles.map((q) => q.y)) + r + PAD);
  return x0 < 0 || y0 < 0 || x1 > vw || y1 > vh ? null : { circles, width, box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
}

// update の返り値の x, y, ok は、選んだ場所の模様の点を、つなげて並べたもの(最初のコマからのずれ。画素)
export function createFourTracker(region, gray, opt = FOUR) {
  const { box } = region, half = Math.max(5, Math.min(10, Math.round(region.width * 0.045)));
  const spots = region.circles.map((c) => {
    const size = Math.ceil(c.r + PAD), x = Math.max(0, Math.round(c.x - box.x) - size), y = Math.max(0, Math.round(c.y - box.y) - size);
    const w = Math.min(box.w, x + 2 * size + 1) - x, h = Math.min(box.h, y + 2 * size + 1) - y;
    const cut = (frame) => { const out = new Float32Array(w * h); for (let j = 0; j < h; j++) out.set(frame.subarray((y + j) * box.w + x, (y + j) * box.w + x + w), j * w); return out; };
    const accept = (px, py) => Math.hypot(box.x + x + px - c.x, box.y + y + py - c.y) <= c.r;
    return { key: c.key, x, y, cut, tracker: createTracker(cut(gray), w, h, { ...TR, half, margin: 9, grid: 8, minDist: 3, maxPoints: opt.perSpot, minScore: opt.minScore, accept }) };
  }).filter((s) => s.tracker.count >= opt.minSpot);
  let count = 0;
  const ranges = {};   // 場所ごとの、点の番号の範囲
  for (const s of spots) { ranges[s.key] = [count, count + s.tracker.count]; count += s.tracker.count; }
  function update(frame) {
    const x = new Float32Array(count), y = new Float32Array(count), ok = new Uint8Array(count);
    let jumps = 0, losts = 0;
    for (const s of spots) { const r = s.tracker.update(s.cut(frame)), at = ranges[s.key][0]; x.set(r.x, at); y.set(r.y, at); ok.set(r.ok, at); jumps += r.jumped ? 1 : 0; losts += r.mostlyLost ? 1 : 0; }
    // 半分以上の場所で起きた時だけ、「大きく動いた」とする
    const jumped = jumps >= spots.length / 2, mostlyLost = losts >= spots.length / 2;
    return { x, y, ok, jumped, mostlyLost, moved: jumped || mostlyLost };
  }
  const positions = () => spots.flatMap((s) => s.tracker.positions().map((p) => ({ x: box.x + s.x + p.x, y: box.y + s.y + p.y, ok: p.ok, ref: false })));
  return { count, spots: spots.map((s) => s.key), ranges, usable: spots.length >= Math.min(opt.minSpots, region.circles.length), update, positions };
}

// 1か所だけの記録を取り出す
export const spotSamples = (samples, [from, to]) => samples.map((s) => ({ ...s, x: s.x.subarray(from, to), y: s.y.subarray(from, to), ok: s.ok.subarray(from, to) }));
