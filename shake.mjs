// shake.mjs — 手ぶれの補正(試作)。画面を使わない、純粋な計算。
//   1) 人でない所(背景)の、模様のはっきりした点を追う
//   2) コマごとに、点の動きから、画面全体のずれと回転を求めて、つなげる(1点だけ違う動きをした時は、除く)
//   3) 肩は、切り出しを、その動きに合わせて動かし、残りの端数も、肩の境目の上下の動きから引く
//      ほかの方法は、動きを打ち消した切り出し(steadyTransform)を作り直して、もう一度追う
//   弱点: スマホの平行移動では、近くの人の方が、遠くの背景より大きくずれて映るので、引ききれない
import { TR, createTracker } from "./track.mjs";
import { BR, analyze } from "./breath.mjs";
import { SIDE_NAMES } from "./shoulder.mjs";
import { SH_TRACK, bandBox, createShoulderTracker } from "./shoulder_track.mjs";
export const SHAKE = {     // ★ すべて仮の値
  long: 640,               // 背景を見る映像の、長い辺の上限(画素)。大きい映像は縮める
  minPoints: 8,            // 動きを求める、点の数の下限
  maxPoints: 40, grid: 10, minDist: 14,
  minScore: 8,             // 模様の強さの下限。無地の壁のざらつきを、点にしないため
  personMax: 0.2,          // 人の確からしさが、これ以下の所だけを背景とみなす
  keepOut: 18,             // 人から、これだけ離れた所だけを使う(縮めた後の画素)
  minSpread: 0.1,          // 点の散らばり(標準偏差 ÷ 長い辺)の下限。せまい時は、回転を求めない
  outlier: 3, outlierPx: 0.3,   // 全体の動きとの差が、中央値の3倍と 0.3 画素の、両方を超える点は除く
  minAgree: 0.6,           // 同じ動きをした点の割合の下限
  margin: 24,              // 肩の切り出しの余裕(映像の画素)。引ききれない動きのため、補正なしより広い
  sameRate: 1.5,           // 補正した回数と、手ぶれの速さの差が、これ以下なら注意を出す(回/分)
  sameRange: 0.5,          // その時の、手ぶれの幅の下限(画素)
  slopeSpan: 5,            // 肩の線の傾きを求める、前後の点の数
};

const median = (a) => { if (!a.length) return 0; const s = [...a].sort((p, q) => p - q), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a, f) => a.reduce((s, p) => s + f(p), 0) / a.length;

export function smallSize(vw, vh, opt = SHAKE) {
  const scale = Math.min(1, opt.long / Math.max(vw, vh));
  return { w: Math.round(vw * scale), h: Math.round(vh * scale) };
}

// 点を選んでよい場所か(縮めた映像の位置)。person: 人の確からしさ。まわりも人でない所だけ
export function backgroundFilter(person, w, h, opt = SHAKE) {
  const at = (x, y) => person.data[Math.min(person.h - 1, Math.max(0, Math.floor((y / h) * person.h))) * person.w + Math.min(person.w - 1, Math.max(0, Math.floor((x / w) * person.w)))];
  const steps = [-1, -0.5, 0, 0.5, 1].map((v) => v * opt.keepOut);
  return (x, y) => steps.every((dy) => steps.every((dx) => at(x + dx, y + dy) <= opt.personMax));
}

// 点の動き { x, y, u, v }(x, y は画面の中心から)に合う、全体のずれ(tx, ty)と回転(r)。決められない時は null
export function fitMotion(points, long, opt = SHAKE) {
  if (points.length < opt.minPoints) return null;
  let m = { tx: median(points.map((p) => p.u)), ty: median(points.map((p) => p.v)), r: 0 }, used = points;
  for (let k = 0; k < 4; k++) {
    const err = points.map((p) => Math.hypot(p.u - (m.tx - m.r * p.y), p.v - (m.ty + m.r * p.x)));
    const limit = Math.max(opt.outlierPx, opt.outlier * median(err));
    used = points.filter((_, i) => err[i] <= limit);
    if (used.length < opt.minPoints || used.length < opt.minAgree * points.length) return null;
    const x = mean(used, (p) => p.x), y = mean(used, (p) => p.y), u = mean(used, (p) => p.u), v = mean(used, (p) => p.v);
    const size = mean(used, (p) => (p.x - x) ** 2 + (p.y - y) ** 2);
    const r = Math.sqrt(size) < opt.minSpread * long ? 0 : mean(used, (p) => (p.x - x) * (p.v - v) - (p.y - y) * (p.u - u)) / size;
    m = { tx: u + r * y, ty: v - r * x, r };
  }
  return { ...m, used: used.length };
}

// 背景の動きを追う。gray: 縮めた映像の明るさ(w × h)。accept: 点を選んでよい場所。scale: 映像の画素 ÷ 縮めた画素
export function createShake(gray, w, h, accept, scale, opt = SHAKE) {
  const tracker = createTracker(gray, w, h, { ...TR, maxPoints: opt.maxPoints, grid: opt.grid, minDist: opt.minDist, minScore: opt.minScore, accept });
  const cx = w / 2, cy = h / 2, total = { a: 0, x: 0, y: 0 };   // 最初のコマからの、回転とずれ
  let prev = tracker.positions();
  // 最初のコマで (x, y) にあった物が、カメラの動きだけで、どれだけずれたか(映像の画素)
  const at = (x, y) => {
    const px = x / scale - cx, py = y / scale - cy, c = Math.cos(total.a), s = Math.sin(total.a);
    return { u: (c * px - s * py + total.x - px) * scale, v: (s * px + c * py + total.y - py) * scale };
  };
  // ok が false のコマは、動きが分からない(計算から除く)
  function update(frame) {
    tracker.update(frame);
    const now = tracker.positions(), moves = [];
    now.forEach((p, i) => { const q = prev[i]; if (p.ok && q.ok) moves.push({ x: q.x - cx, y: q.y - cy, u: p.x - q.x, v: p.y - q.y }); });
    prev = now;
    const m = fitMotion(moves, Math.max(w, h), opt);
    if (!m) return false;
    const c = Math.cos(m.r), s = Math.sin(m.r), x = total.x, y = total.y;
    total.x = c * x - s * y + m.tx; total.y = s * x + c * y + m.ty; total.a += m.r;
    return true;
  }
  const positions = () => prev.map((p) => ({ x: p.x * scale, y: p.y * scale, ok: p.ok }));
  // いまの、最初のコマからの回転とずれ(映像の画素)。cx, cy は回転の中心
  const pose = () => ({ a: total.a, tx: total.x * scale, ty: total.y * scale, cx: cx * scale, cy: cy * scale });
  return { count: tracker.count, usable: tracker.count >= opt.minPoints, update, at, pose, positions };
}

// カメラの動きを打ち消して切り出すための、canvas の setTransform の値 [a, b, c, d, e, f]。
// この値を設定して映像の全体を (0, 0) に描くと、切り出し box に、最初のコマと同じ位置の物が映る(端数も補う)
export function steadyTransform(pose, box) {
  const c = Math.cos(pose.a), s = Math.sin(pose.a), x = pose.cx + pose.tx, y = pose.cy + pose.ty;
  return [c, -s, s, c, pose.cx - box.x - (c * x + s * y), pose.cy - box.y - (-s * x + c * y)];
}

// 線の、点ごとの傾き(前後の点に直線を当てはめる)
export function slopes(line, span = SHAKE.slopeSpan) {
  return line.map((_, i) => {
    const near = line.slice(Math.max(0, i - span), i + span + 1), x = mean(near, (p) => p.x), y = mean(near, (p) => p.y), d = mean(near, (p) => (p.x - x) ** 2);
    return d > 0 ? mean(near, (p) => (p.x - x) * (p.y - y)) / d : 0;
  });
}

// 背景の動きに合わせて切り出しを動かしながら、肩の境目を追う。grab: 四角 → その明るさ
export function createSteadyShoulder(band, vw, vh, grab, opt = SHAKE) {
  const box = bandBox(band, vw, vh, { ...SH_TRACK, margin: opt.margin });
  if (!box) return { count: 0, usable: false };
  const tracker = createShoulderTracker(band, box, grab(box)), all = slopes(band.line);
  const columns = tracker.columns.map((c) => ({ ...c, slope: all[c.index] }));
  const mid = { x: box.x + box.w / 2, y: box.y + box.h / 2 }, clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let prev = null;
  function update(shake, known) {
    const m = shake.at(mid.x, mid.y);
    const ix = clamp(Math.round(m.u), -box.x, vw - box.w - box.x), iy = clamp(Math.round(m.v), -box.y, vh - box.h - box.y);
    const r = tracker.update(grab({ ...box, x: box.x + ix, y: box.y + iy }));
    // 斜めの線は、横にずれても、同じ列では上下に動いて見える。その分(傾き × 横のずれ)も引く
    const y = r.y.map((v, i) => { const c = columns[i], s = shake.at(c.x, c.y); return v - (s.v - iy) + c.slope * (s.u - ix); });
    const steps = prev ? [...y].flatMap((v, i) => (r.ok[i] && prev.ok[i] ? [Math.abs(v - prev.y[i])] : [])) : [];
    const jumped = median(steps) > SH_TRACK.jumpPx;
    prev = { y, ok: r.ok };
    return { y, ok: r.ok, jumped, mostlyLost: r.mostlyLost, moved: !known || jumped || r.mostlyLost };
  }
  return { count: tracker.count, usable: tracker.usable, update };
}

// 背景の動きのまとめ。moves: [{ t, u, v, known }](画面の中心のずれ)。rates: 横と縦の揺れの速さ(回/分。揺れが小さい時は入れない)
export function shakeSummary(moves, opt = SHAKE) {
  const good = moves.filter((m) => m.known), range = {}, rates = [];
  for (const [key, k] of [["x", "u"], ["y", "v"]]) {
    const v = good.map((m) => m[k]);
    range[key] = v.length ? v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b)) : 0;
    const rough = range[key] < opt.sameRange ? null : analyze(moves.map((m) => ({ t: m.t, y: [m[k]], ok: [1], moved: !m.known })), { ...BR, keys: ["y"] }).rough;
    if (rough != null) rates.push(rough);
  }
  return { frames: moves.length, known: good.length, range, rates };
}

// 補正した回数は、いつも参考(人が背景より大きくずれると、手ぶれが残り、はっきりした波になるため)
export const steadyLabel = (r) => (r?.rough != null ? r.rough.toFixed(1) + "(参考)" : "測れません");
// 比較の表の1マス。row: "now"、"avg"、"sine"
export function compareSteady(last, row) {
  if (!last?.shake) return "—";
  return last.sides.map((side) => { const r = last.steady[side]; return SIDE_NAMES[side] + " " + steadyLabel(row === "now" ? r : r?.[row]); }).join("\n") || "—";
}
// 補正した回数が、手ぶれに近い速さの肩
export const sameAsShake = (last, opt = SHAKE) => (last.sides || []).filter((side) => { const v = last.steady[side]?.rough; return v != null && last.shake.rates?.some((r) => Math.abs(r - v) <= opt.sameRate); });

// 肩のほかの、補正した結果のうち、回数が手ぶれに近い速さの方法の名前。last.fix: { neck: { result, pyr, phase }, notch: {…}, extras: { nose, bridge } }
export const FIX_NAMES = { neck: "首の", notch: "胸骨上窩の", result: "点の動き", proj: "縦の射影", bridge: "鼻すじ", rightProj: "右肩の射影", leftProj: "左肩の射影", bridgeProj: "鼻すじの射影" };
export function fixedSameAsShake(last, opt = SHAKE) {
  if (!last.fix) return [];
  const list = Object.entries(last.fix).flatMap(([key, group]) => Object.entries(group).map(([kind, r]) => [(key === "extras" ? "" : FIX_NAMES[key]) + FIX_NAMES[kind], r]));
  return list.filter(([, r]) => !r?.fast && r?.rough != null && last.shake.rates?.some((v) => Math.abs(v - r.rough) <= opt.sameRate)).map(([name]) => name);
}

// 測定の後の文。s: { count(背景の点), usable } と shakeSummary の結果。same: sameAsShake(肩の左右)と fixedSameAsShake(名前)の結果
export function shakeText(s, same = []) {
  if (!s) return "";
  if (!s.usable) return "手ぶれの補正: 背景に模様のある点が足りないので、補正していません(" + s.count + " 個。" + SHAKE.minPoints + " 個以上が必要)。スマホを台に置いてください";
  const head = "手ぶれの補正: 背景の点 " + s.count + " 個";
  if (!s.frames) return head;
  return head + " / 背景の揺れの幅 上下 " + s.range.y.toFixed(1) + "、左右 " + s.range.x.toFixed(1) + " 画素 / 動きが分かったコマ " + Math.round((100 * s.known) / s.frames) + "%"
    + (same.length ? "。注意: " + same.map((k) => (SIDE_NAMES[k] ? SIDE_NAMES[k] + "肩" : k)).join("と") + "の補正した回数は、手ぶれに近い速さです。呼吸ではなく、手ぶれの残りかもしれません" : "");
}
