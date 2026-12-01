// shoulder_track_test.mjs — 肩の境目の上下の動きを追う試験(作り物の画像)。  実行: node shoulder_track_test.mjs
import { SH_TRACK, bandBox, createShoulderTracker } from "./shoulder_track.mjs";
import { BR, analyze } from "./breath.mjs";
import { blur } from "./track.mjs";
import { rand } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (detail ? "  (" + detail + ")" : "")); if (!cond) failures.push(name); };
const VW = 320, VH = 200;
const edge = (x) => 90 + (x - 40) * 0.35;
const band = { line: Array.from({ length: 30 }, (_, i) => ({ x: 40 + i * 4, y: edge(40 + i * 4) })), half: 18 };
const box = bandBox(band, VW, VH);
// なだらかな肩の境目(上が明るい背景、下が暗い服)。dy: 上下の動き(下が正)
function image({ dy = 0, noise = 2, seed = 1, gain = 1, flat = false } = {}) {
  const r = rand(seed), g = new Float32Array(box.w * box.h);
  for (let j = 0; j < box.h; j++) for (let i = 0; i < box.w; i++) {
    const d = box.y + j - (edge(box.x + i) + dy), v = flat ? 120 : 60 + 140 / (1 + Math.exp(d / 1.5));
    g[j * box.w + i] = v * gain + (r() * 2 - 1) * noise;
  }
  return blur(g, box.w, box.h);
}

check("T1 切り出す四角は、帯と余裕を含む", box.x <= 40 - SH_TRACK.side && box.y <= edge(40) - 18 - 9 && box.x + box.w >= 156 + SH_TRACK.side && box.y + box.h >= edge(156) + 18 + 9 && bandBox(null, VW, VH) === null, JSON.stringify(box));
{
  const t = createShoulderTracker(band, box, image({ noise: 0 }));
  const errs = [0.1, 0.4, -0.7, 2.3].map((dy) => { const r = t.update(image({ dy, noise: 0 })); return Math.max(...[...r.y].map((v) => Math.abs(v - dy))); });
  check("T2 上下のずれを、細かく求める(0.1、0.4、-0.7、2.3 画素。誤差 0.05 以内)", t.count === 30 && t.usable && errs.every((e) => e < 0.05), errs.map((e) => e.toFixed(3)).join(" "));
  const r = t.update(image({ dy: 2.3, noise: 0, gain: 1.2 }));
  check("T3 全体の明るさの濃さが変わっても、位置は変わらない", Math.max(...[...r.y].map((v) => Math.abs(v - 2.3))) < 0.05);
}
{
  const t = createShoulderTracker(band, box, image({ flat: true }));
  check("T4 境目がない時は、使える列がない", t.count === 0 && !t.usable);
}
function run({ sec = 30, fps = 15, motion = () => 0, noise = 3, seed = 1, away = () => false } = {}) {
  let t = null;
  const samples = [];
  for (let k = 0; k < sec * fps; k++) {
    const time = k / fps, img = image({ dy: motion(time), noise, seed: seed * 100000 + k + 1 });
    if (!t) t = createShoulderTracker(band, box, img);
    const r = t.update(img);
    samples.push({ t: time, y: r.y, ok: r.ok, moved: r.moved || away(time), away: away(time), jumped: r.jumped, mostlyLost: r.mostlyLost });
  }
  return analyze(samples, { ...BR, keys: ["y"], average: true });
}
const wave = (bpm, a) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60);
const one = (a) => (a.ok ? a.bpm.toFixed(2) : a.reason + " 参考 " + a.rough);
for (const [bpm, amp] of [[12, 0.3], [18, 0.1], [15, 2]]) {
  const a = run({ motion: wave(bpm, amp) });
  check("T5 通しで: " + bpm + " 回/分(" + amp + " 画素)を、±1 で当てる(3つの判定)", a.ok && Math.abs(a.bpm - bpm) <= 1 && a.avg.ok && Math.abs(a.avg.bpm - bpm) <= 1 && Math.abs(a.sine.rough - bpm) <= 1, one(a) + " / " + one(a.avg) + " / " + a.sine.rough);
}
{
  const given = [];
  for (let s = 1; s <= 20; s++) { const a = run({ seed: 20 + s }); if (a.ok || a.avg.ok) given.push(s + ": " + one(a) + " / " + one(a.avg)); }
  check("T6 動きがなく、ざらつきだけ(20通り)では、判定を出さない(1回まで)", given.length <= 1, given.join(" | "));
  const drop = run({ motion: wave(15, 0.3), away: () => true });
  check("T7 ずっと顔がずれている時は、判定にせず、参考の波", !drop.ok && drop.reference && drop.quality.unfiltered && !drop.avg.ok, one(drop));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
