// shake_test.mjs — 手ぶれの補正の試験(作り物の映像)。  実行: node shake_test.mjs
import { steadyTransform, fixedSameAsShake, SHAKE, smallSize, backgroundFilter, fitMotion, createShake, createSteadyShoulder, slopes, shakeText, shakeSummary, sameAsShake, compareSteady } from "./shake.mjs";
import { bandBox, createShoulderTracker } from "./shoulder_track.mjs";
import { BR, analyze } from "./breath.mjs";
import { blur } from "./track.mjs";
import { rand } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const W = 320, H = 240, cx = W / 2, cy = H / 2;
check("B1 大きい映像は、長い辺を 640 に縮める。小さい映像は、そのまま", JSON.stringify([smallSize(960, 1280), smallSize(320, 240)]) === JSON.stringify([{ w: 480, h: 640 }, { w: 320, h: 240 }]));
{
  const r = rand(3), make = (tx, ty, a, n = 30) => Array.from({ length: n }, () => { const x = (r() - 0.5) * 300, y = (r() - 0.5) * 200; return { x, y, u: tx - a * y, v: ty + a * x }; });
  const bad = make(1.2, -0.7, 0.004); for (let i = 0; i < 6; i++) { bad[i].u += 4; bad[i].v -= 3; }
  const m = fitMotion(bad, 320);
  check("B2 ずれと回転を求める。30点のうち6点が違う動きをしても、影響しない", m && Math.abs(m.tx - 1.2) < 1e-6 && Math.abs(m.ty + 0.7) < 1e-6 && Math.abs(m.r - 0.004) < 1e-8 && m.used === 24, JSON.stringify(m));
  const half = make(1, 0, 0); for (let i = 0; i < 15; i++) half[i].u = (r() - 0.5) * 20;
  check("B3 点が少ない時、半分がばらばらに動く時は、決めない", fitMotion(make(1, 1, 0, 7), 320) === null && fitMotion(half, 320) === null);
  check("B4 傾き", slopes(Array.from({ length: 20 }, (_, i) => ({ x: i * 4, y: 10 + i * 1.4 }))).every((s) => Math.abs(s - 0.35) < 1e-9));
}

// 場面: 模様のある背景の前に、肩(右下がりの線の下)。cam(t) = { x, y, a }: カメラの動き。near: 人のずれが、背景の何倍か(1 = 回転だけの手ぶれ)
const lineY = (x) => 150 + (x - 160) * 0.35, RN = rand(9), GRID = Float32Array.from({ length: 4096 }, () => RN() * 2 - 1);
const tex = (x, y, cell) => { const gx = x / cell, gy = y / cell, i = Math.floor(gx), j = Math.floor(gy), u = gx - i, v = gy - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), g = (p, q) => GRID[((q & 63) << 6) | (p & 63)]; return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
function scene(cam, breath, { near = 1, plain = false, noise = 2, seed = 1 } = {}) {
  const g = new Float32Array(W * H), r = rand(seed), c = Math.cos(cam.a), s = Math.sin(cam.a);
  const back = (x, y, k) => { const px = x - cx - cam.x * k, py = y - cy - cam.y * k; return [c * px + s * py + cx, -s * px + c * py + cy]; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [ax, ay] = back(x, y, near), d = ay - breath - lineY(ax), cover = 1 / (1 + Math.exp(-d / 0.8));
    const [bx, by] = near === 1 ? [ax, ay] : back(x, y, 1);
    g[y * W + x] = (plain ? 170 : 170 + 50 * tex(bx + 500, by + 500, 9)) * (1 - cover) + 45 * cover + (r() * 2 - 1) * noise;
  }
  return g;
}
const person = { w: W, h: H, data: Float32Array.from({ length: W * H }, (_, i) => (Math.floor(i / W) >= lineY(i % W) - 2 ? 0.95 : 0.05)) };
const band = { line: Array.from({ length: 22 }, (_, i) => ({ x: 120 + i * 4, y: lineY(120 + i * 4) })), half: 14 };
const still = () => ({ x: 0, y: 0, a: 0 });
function run({ cam = still, breath = () => 0, sec = 30, fps = 10, ...o } = {}) {
  let img = null, shake = null, steady = null, raw = null;
  const cut = (box) => { const g = new Float32Array(box.w * box.h); for (let j = 0; j < box.h; j++) for (let i = 0; i < box.w; i++) g[j * box.w + i] = img[(box.y + j) * W + box.x + i]; return blur(g, box.w, box.h); };
  const box = bandBox(band, W, H), a = [], b = []; const moves = [], c0 = cam(0); let worst = 0, known = 0;
  for (let k = 0; k < sec * fps; k++) {
    const t = k / fps, c1 = cam(t), c = { x: c1.x - c0.x, y: c1.y - c0.y, a: c1.a - c0.a };   // 最初のコマを、動きの始まりにする
    img = scene(c, breath(t), { ...o, seed: (o.seed || 1) * 10000 + k });
    if (!shake) { shake = createShake(img, W, H, backgroundFilter(person, W, H), 1); if (!shake.usable) return { count: shake.count, usable: false }; steady = createSteadyShoulder(band, W, H, cut); raw = createShoulderTracker(band, box, cut(box)); }
    const ok = shake.update(img), r = raw.update(cut(box)), s = steady.update(shake, ok); known += ok;
    const px = 160 - cx, py = 150 - cy, m = shake.at(160, 150), u = Math.cos(c.a) * px - Math.sin(c.a) * py + c.x - px, v = Math.sin(c.a) * px + Math.cos(c.a) * py + c.y - py;
    worst = Math.max(worst, Math.hypot(m.u - u, m.v - v));
    const mid = shake.at(cx, cy); moves.push({ t, u: mid.u, v: mid.v, known: ok });
    a.push({ t, ...r }); b.push({ t, ...s });
  }
  const go = (x) => analyze(x, { ...BR, keys: ["y"], average: true });
  return { usable: true, count: shake.count, worst, known: known / a.length, raw: go(a), fixed: go(b), sum: shakeSummary(moves) };
}
const wave = (bpm, amp, p = 0) => (t) => amp * Math.sin((2 * Math.PI * bpm * t) / 60 + p);
const one = (r) => (r.ok ? r.bpm.toFixed(1) + "(判定)" : (r.rough?.toFixed(1) ?? "—") + "(参考 " + r.reason + ")");
const show = (r) => "補正なし " + one(r.raw) + " → あり " + one(r.fixed) + " / 背景の点 " + r.count + " 動きの誤差 " + r.worst.toFixed(2) + " 画素 分かったコマ " + Math.round(r.known * 100) + "%";
const hits = (r, bpm) => r.ok && Math.abs(r.bpm - bpm) <= 1;

{
  const r = run({ breath: wave(15, 0.6) });
  check("B5 カメラが動かない時は、補正しても 15 回/分のまま", hits(r.raw, 15) && hits(r.fixed, 15), show(r));
}
// ゆっくり大きく流れる手ぶれ(横、縦、回転)に、細かい震えを足す
const hand = (bpm, size) => (t) => ({ x: wave(bpm * 0.7, size, 1)(t) + wave(70, 0.4)(t), y: wave(bpm, size)(t) + wave(95, 0.4, 2)(t), a: wave(bpm * 1.2, size * 0.0015, 0.5)(t) });
for (const size of [2, 8, 16]) {
  const r = run({ cam: hand(23, size), breath: wave(15, 0.6) });
  check("B6 手ぶれ(23 回/分、±" + size + " 画素)があっても、補正すると 15 ± 1 回/分。背景の動きの誤差は、動く幅の 2% 未満", hits(r.fixed, 15) && !hits(r.raw, 15) && r.worst < 0.02 * 2 * size, show(r));
}
{
  const r = run({ cam: (t) => ({ x: wave(23, 5)(t), y: 0, a: 0 }), breath: wave(15, 0.6) });
  check("B7 横だけの手ぶれ(斜めの肩の線では、上下に見える)も、補正する", hits(r.fixed, 15), show(r));
  const given = [];
  for (let s = 1; s <= 5; s++) { const q = run({ cam: hand(15, 3), seed: s }); if (q.fixed.ok || q.fixed.avg.ok) given.push(show(q)); if (s === 1) console.log("   (参考) 呼吸なし、手ぶれ 15 回/分: " + show(q)); }
  check("B8 呼吸がなく、手ぶれだけ(15 回/分。5通り)の時、補正すると、判定を出さない(1回まで)", given.length <= 1, given.join(" | "));
}
{
  const r = run({ plain: true, noise: 3 });
  check("B9 無地の壁では、補正しない。台に置くように、文で伝える", !r.usable && /台に置いてください/.test(shakeText(r)), "点 " + r.count);
  check("B10 測定の後の文", shakeText({ usable: true, count: 20, frames: 200, known: 190, range: { x: 3, y: 4.26 } }) === "手ぶれの補正: 背景の点 20 個 / 背景の揺れの幅 上下 4.3、左右 3.0 画素 / 動きが分かったコマ 95%" && shakeText(null) === "");
}
// 弱点: 平行移動で、人が背景より大きくずれる時は、手ぶれが残る
for (const near of [1.1, 1.5, 3]) {
  const r = run({ cam: (t) => ({ ...hand(23, 3)(t), a: 0 }), breath: wave(15, 0.6), near }), last = { sides: ["right"], steady: { right: r.fixed }, shake: { usable: true, count: r.count, ...r.sum } }, same = sameAsShake(last);
  console.log("   (弱点の記録) 人のずれが背景の " + near + " 倍、±3 画素: " + show(r) + " 注意 " + (same.length ? "あり" : "なし"));
  if (near === 1.5) check("B11 手ぶれが残って、手ぶれの速さを出した時は、注意を出し、「判定」とは書かない", same.length === 1 && /手ぶれの残りかも/.test(shakeText(last.shake, same)) && /^右 2[234]\.\d\(参考\)$/.test(compareSteady(last, "now")), compareSteady(last, "now"));
}
{
  // 打ち消しの変換: 最初のコマで p0 にあった物が、いま映っている位置 p に、変換をかけると、切り出しの中の p0 の位置に戻る
  const pose = { a: 0.03, tx: 7.5, ty: -4.25, cx: 320, cy: 240 }, box = { x: 200, y: 150, w: 100, h: 60 }, [a, b, c, d, e, f] = steadyTransform(pose, box);
  const errs = [[200, 150], [300, 210], [250, 180]].map(([x0, y0]) => {
    const x = Math.cos(pose.a) * (x0 - pose.cx) - Math.sin(pose.a) * (y0 - pose.cy) + pose.cx + pose.tx, y = Math.sin(pose.a) * (x0 - pose.cx) + Math.cos(pose.a) * (y0 - pose.cy) + pose.cy + pose.ty;
    return Math.hypot(a * x + c * y + e - (x0 - box.x), b * x + d * y + f - (y0 - box.y));
  });
  check("B12 打ち消しの変換は、ずれと回転を、元の位置に戻す", Math.max(...errs) < 1e-9, JSON.stringify(errs));
  const zero = steadyTransform({ a: 0, tx: 0, ty: 0, cx: 320, cy: 240 }, box);
  check("B13 動きがない時は、ただの切り出し", zero.every((v, i) => Math.abs(v - [1, 0, 0, 1, -200, -150][i]) < 1e-9), JSON.stringify(zero));
  const last = { fix: { extras: { rightProj: { rough: 23.2 } }, neck: { result: { rough: 15 }, proj: { rough: 22 } } }, shake: { rates: [23] } };
  const names = fixedSameAsShake(last);
  check("B14 補正した回数が手ぶれに近い方法を、名前で挙げて、注意に出す", names.join() === "右肩の射影,首の縦の射影" && /注意: 右肩の射影と首の縦の射影の補正した回数/.test(shakeText({ usable: true, count: 20, frames: 9, known: 9, range: { x: 1, y: 1 } }, names)) && fixedSameAsShake({ fix: null }).length === 0, names.join());
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
