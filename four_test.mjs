// four_test.mjs — 顔の4点の動きを追う試験(作り物の顔の点と模様)。  実行: node four_test.mjs
import { SPOTS, fourRegion, createFourTracker, spotSamples } from "./four.mjs";
import { FACE } from "./guide.mjs";
import { BR, analyze } from "./breath.mjs";
import { blur } from "./track.mjs";
import { makeTexture } from "./test_images.mjs";
import { makeFace } from "./test_face.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const frame = { w: 1280, h: 720 }, face = makeFace({ frame, cx: 640, top: 150, h: 240, w: 180 });
const region = fourRegion(face, frame.w, frame.h), box = region.box, tex = makeTexture(7, 5, 30);
check("Q0 白い丸で出している4点と、同じ点を使う", JSON.stringify(Object.values(FACE).sort()) === JSON.stringify([10, 152, 234, 454].sort()), JSON.stringify(FACE));
check("Q1 4つの円が、点の内側に出る。顔なし、小さい顔、はみ出す顔では、測らない", region.circles.length === 4 && Math.abs(region.circles[0].y - 168) < 1 && Math.abs(region.circles[1].y - 372) < 1 && Math.abs(region.circles[2].x - 568) < 1 && Math.abs(region.circles[3].x - 712) < 1
  && fourRegion(null, 1280, 720) === null && fourRegion(makeFace({ frame, h: 60 }), 1280, 720) === null && fourRegion(makeFace({ frame, cx: 60 }), 1280, 720) === null, JSON.stringify(region.circles.map((c) => [Math.round(c.x), Math.round(c.y)])));
const image = ({ dx = 0, dy = 0, seed = 1, noise = 2 }) => blur(tex.render(box.w, box.h, { dx, dy, noise, seed }), box.w, box.h);
function run({ dx = () => 0, dy = () => 0, seed = 1 } = {}) {
  let t = null;
  const samples = [];
  for (let k = 0; k < 300; k++) { const time = k / 10, img = image({ dx: dx(time), dy: dy(time), seed: seed * 100000 + k }); if (!t) t = createFourTracker(region, img); samples.push({ t: time, ...t.update(img), away: false }); }
  const opt = { ...BR, average: true };
  return { t, all: analyze(samples, opt), each: Object.fromEntries(t.spots.map((key) => [key, analyze(spotSamples(samples, t.ranges[key]), opt)])) };
}
const wave = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60), one = (a) => (a.ok ? a.bpm.toFixed(2) : a.reason + " 参考 " + a.rough);
for (const [bpm, amp] of [[12, 0.5], [18, 0.1]]) for (const dir of ["dy", "dx"]) {
  const a = run({ [dir]: wave(bpm, amp) }), each = SPOTS.map(([k]) => a.each[k]?.avg.rough);
  check("Q2 " + (dir === "dy" ? "上下" : "左右") + " " + bpm + " 回/分(±" + amp + " 画素)を、全体と4か所それぞれで ±1", a.t.usable && a.t.spots.length === 4 && a.all.ok && Math.abs(a.all.bpm - bpm) <= 1 && each.every((v) => Math.abs(v - bpm) <= 1), one(a.all) + " / " + each.join(" "));
}
{
  const given = [];
  for (let s = 1; s <= 8; s++) { const a = run({ seed: 10 + s }); if (a.all.ok || a.all.avg.ok) given.push(s + ": " + one(a.all)); }
  check("Q3 ざらつきだけ(8通り)では、判定を出さない(1回まで)", given.length <= 1, given.join(" | "));
  const flat = new Float32Array(box.w * box.h).fill(120);
  check("Q4 模様がない時は、測らない", !createFourTracker(region, flat).usable);
}
{
  const r1 = fourRegion(face, 1280, 720, undefined, ["chin"]), g = blur(tex.render(r1.box.w, r1.box.h), r1.box.w, r1.box.h), t = createFourTracker(r1, g);
  check("Q5 1か所だけ選ぶと、そこだけを追う。選ばない時は、測らない", r1.circles.length === 1 && t.usable && t.spots.join() === "chin" && fourRegion(face, 1280, 720, undefined, []) === null, t.spots.join() + " " + t.count);
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
