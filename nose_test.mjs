// nose_test.mjs — 鼻翼の動きを追う試験(作り物の顔の点と模様)。  実行: node nose_test.mjs
import { NOSE, noseRegion, headMotion, createNoseTracker, bridgeRegion, createBridgeTracker } from "./nose.mjs";
import { BR, analyze } from "./breath.mjs";
import { blur } from "./track.mjs";
import { makeTexture, rand } from "./test_images.mjs";
import { makeFace } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const frame = { w: 1280, h: 720 }, face = makeFace({ frame, cx: 640, top: 150, h: 240, w: 180 });
const region = noseRegion(face, frame.w, frame.h), box = region.box;

// 模様の明るさを、小数の位置で読めるようにしておく
const S = 400, tex = makeTexture(7, 5, 30).render(S, S);
const read = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, k = j * S + i; return (tex[k] * (1 - u) + tex[k + 1] * u) * (1 - v) + (tex[k + S] * (1 - u) + tex[k + S + 1] * u) * v; };
// flare: 鼻翼が外へ動く量(画素)。中心から離れるほど弱くなる。hx, hy, zoom: 頭の動き
function image({ flare = 0, hx = 0, hy = 0, zoom = 0, noise = 2, seed = 1 } = {}) {
  const n = rand(seed), g = new Float32Array(box.w * box.h), cx = box.w / 2, cy = box.h / 2, s = region.width * 0.2;
  const R = { x: region.right.x - box.x, y: region.right.y - box.y }, L = { x: region.left.x - box.x, y: region.left.y - box.y };
  for (let j = 0; j < box.h; j++) for (let i = 0; i < box.w; i++) {
    const x = cx + (i - hx - cx) / (1 + zoom), y = cy + (j - hy - cy) / (1 + zoom);
    const bump = (c) => Math.exp(-((x - c.x) ** 2 + (y - c.y) ** 2) / (2 * s * s));
    g[j * box.w + i] = read(x - flare * (bump(L) - bump(R)) + 60, y + 60) + (n() * 2 - 1) * noise;
  }
  return blur(g, box.w, box.h);
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

check("N1 鼻翼の左右、間の幅、切り出す四角", Math.abs(region.width - 43.2) < 0.1 && region.right.x < region.left.x && box.x > 0 && box.w < 200, JSON.stringify(box));
check("N2 顔なし、小さい顔、はみ出す顔では、測らない", noseRegion(null, 1280, 720) === null && noseRegion(makeFace({ frame, h: 60 }), 1280, 720) === null && noseRegion(makeFace({ frame, cx: 10 }), 1280, 720) === null);
{
  const pts = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 10, y: Math.floor(i / 4) * 12 })).map((p) => ({ ...p, dx: 1 + 0.01 * p.x - 0.02 * p.y, dy: -2 + 0.02 * p.x + 0.01 * p.y }));
  pts[5].dx += 5;
  const q = headMotion(pts)(50, 7);
  check("N3 移動・回転・大きさを求め、合わない点を除く", Math.abs(q.dx - 1.36) < 1e-6 && Math.abs(q.dy + 0.93) < 1e-6, JSON.stringify(q));
  check("N4 基準の点が少ないと、求めない", headMotion(pts.slice(0, NOSE.minRef - 1)) === null);
}
{
  const t = createNoseTracker(region, image({ noise: 0 }));
  check("N5 鼻翼と基準の点が選ばれる", t.usable, "鼻翼 " + t.count + " / 基準 " + t.refs);
  const still = mean([...t.update(image({ noise: 0, hx: 1.3, hy: -0.8, zoom: 0.01 })).out]);
  check("N6 頭だけが動いても、鼻翼の動きにならない(0.05 画素以内)", Math.abs(still) < 0.05, still.toFixed(3));
  const open = mean([...t.update(image({ noise: 0, flare: 0.5, hx: 1.3, hy: -0.8 })).out]);
  check("N7 広がると、正の値になる", open > 0.15 && open < 0.6, open.toFixed(3));
}
function run({ sec = 30, fps = 10, flare = () => 0, head = () => 0, noise = 2, seed = 1 } = {}) {
  let t = null;
  const samples = [];
  for (let k = 0; k < sec * fps; k++) {
    const time = k / fps, img = image({ flare: flare(time), hy: head(time), hx: head(time) / 2, noise, seed: seed * 100000 + k + 1 });
    if (!t) t = createNoseTracker(region, img);
    samples.push({ t: time, ...t.update(img), away: false });
  }
  return analyze(samples, { ...BR, keys: ["out"], average: true });
}
const wave = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60);
const one = (a) => (a.ok ? a.bpm.toFixed(2) : a.reason + " 参考 " + a.rough);
for (const [bpm, amp] of [[12, 0.5], [18, 0.3], [15, 0.15]]) {
  const a = run({ flare: wave(bpm, amp) });
  check("N8 通しで: " + bpm + " 回/分(鼻翼の中心で ±" + amp + " 画素)を、±1 で当てる", a.ok && Math.abs(a.bpm - bpm) <= 1 && a.avg.ok && Math.abs(a.avg.bpm - bpm) <= 1, one(a) + " / " + one(a.avg));
}
{
  const a = run({ flare: wave(15, 0.3), head: wave(24, 1) });
  check("N9 頭が 24 回/分(±1 画素)でゆれていても、鼻翼の 15 回/分を当てる", a.ok && Math.abs(a.bpm - 15) <= 1, one(a) + " / " + one(a.avg));
  const given = [];
  for (let s = 1; s <= 10; s++) { const b = run({ seed: 20 + s }); if (b.ok || b.avg.ok) given.push(s + ": " + one(b) + " / " + one(b.avg)); }
  check("N10 ざらつきだけ(10通り)では、判定を出さない(1回まで)", given.length <= 1, given.join(" | "));
  const h = run({ head: wave(15, 1) });
  check("N11 頭だけが 15 回/分でゆれる時は、判定を出さない", !h.ok && !h.avg.ok, one(h) + " / " + one(h.avg) + " 大きさ " + h.quality.amp.toFixed(3));
}
// ---- 鼻すじから鼻先の上下 ----
const br = bridgeRegion(face, frame.w, frame.h);
check("G1 鼻すじの範囲。顔なし、小さい顔では、測らない", br.circles.length === 5 && br.box.h > br.box.w / 2 && bridgeRegion(null, 1280, 720) === null && bridgeRegion(makeFace({ frame, h: 60 }), 1280, 720) === null, JSON.stringify(br.box));
const tipY = br.circles[4].y - br.box.y, topY = br.circles[0].y - br.box.y;
// up: 頭全体の上下、nod: 鼻先ほど大きい上下(下が正)
function bridgeImage({ up = 0, nod = 0, noise = 2, seed = 1 }) {
  const n = rand(seed), b = br.box, g = new Float32Array(b.w * b.h);
  for (let j = 0; j < b.h; j++) { const k = Math.max(0, Math.min(1, (j - topY) / (tipY - topY))); for (let i = 0; i < b.w; i++) g[j * b.w + i] = read(i + 60, j - up - nod * k + 60) + (n() * 2 - 1) * noise; }
  return blur(g, b.w, b.h);
}
function runBridge({ up = () => 0, nod = () => 0, noise = 2, seed = 1 } = {}) {
  let t = null;
  const samples = [];
  for (let k = 0; k < 300; k++) { const time = k / 10, img = bridgeImage({ up: up(time), nod: nod(time), noise, seed: seed * 100000 + k + 1 }); if (!t) t = createBridgeTracker(br, img); samples.push({ t: time, ...t.update(img), away: false }); }
  return { t, up: analyze(samples, { ...BR, keys: ["y"], average: true }), nod: analyze(samples.map((s) => ({ ...s, ok: s.nodOk })), { ...BR, keys: ["nod"], average: true }) };
}
for (const [bpm, amp] of [[12, 0.5], [15, 0.1], [20, 2]]) {
  const a = runBridge({ up: wave(bpm, amp) });
  check("G2 通しで: 頭の上下 " + bpm + " 回/分(±" + amp + " 画素)を、±1 で当てる", a.t.usable && a.t.nodUsable && a.up.ok && Math.abs(a.up.bpm - bpm) <= 1 && a.up.avg.ok, one(a.up) + " 点 " + a.t.count);
  if (amp === 2) check("G3 全体が同じに動く時、鼻先との差は、判定にならない", !a.nod.ok, one(a.nod) + " 大きさ " + a.nod.quality.amp.toFixed(3));
}
{
  const a = runBridge({ up: wave(24, 0.3), nod: wave(15, 0.5) });
  check("G4 鼻先との差は、頭全体の上下(24 回/分)があっても、うなずき(15 回/分)を当てる", a.nod.rough && Math.abs(a.nod.rough - 15) <= 1, one(a.nod));
  const given = [];
  for (let s = 1; s <= 10; s++) { const b = runBridge({ seed: 40 + s }); if (b.up.ok || b.up.avg.ok) given.push(s + ": " + one(b.up)); }
  check("G5 ざらつきだけ(10通り)では、判定を出さない(1回まで)", given.length <= 1, given.join(" | "));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
