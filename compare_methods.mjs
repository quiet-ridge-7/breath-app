// compare_methods.mjs — 点の動き、ピラミッド、位相、縦の射影を、同じ作り物の映像で比べる。  実行: node compare_methods.mjs
//   名前の一部を付けると、その条件だけ: node compare_methods.mjs 揺れ
//   どれも、判定は「スペクトル平均」(まとめの呼吸数に使う判定)。本物の映像ではないので、実際の当たりやすさは分からない。
import { createTracker, blur, TR } from "./track.mjs";
import { createPyramid } from "./pyramid.mjs";
import { createPhase } from "./phase.mjs";
import { createProjection } from "./projection.mjs";
import { BR, analyze } from "./breath.mjs";
import { MEASURE } from "./measure.mjs";
import { makeTexture, rand } from "./test_images.mjs";

const W = 150, H = 70, SEC = 15, FPS = 12, all = () => true;
const POINTS = { ...TR, maxPoints: 150, grid: 14, minDist: 6 };   // app.js と同じ

function createPoints() {
  let tracker = null;
  const samples = [];
  return {
    add(t, gray) {
      if (!tracker) tracker = createTracker(gray, W, H, { ...POINTS, ...MEASURE, minScore: 0.6, accept: all });
      const r = tracker.update(gray);
      samples.push({ t, x: r.x, y: r.y, ok: r.ok, moved: r.moved, away: false, jumped: r.jumped, mostlyLost: r.mostlyLost, step: r.step, lostShare: r.lostShare });
    },
    result: () => (tracker.count >= MEASURE.minPoints ? analyze(samples, { ...BR, average: true }) : null),
  };
}
const METHODS = { "点の動き": createPoints, "ピラミッド": () => createPyramid(W, H, all), "位相": () => createPhase(W, H, all), "縦の射影": () => createProjection(W, H, all) };
const spent = Object.fromEntries(Object.keys(METHODS).map((name) => [name, 0]));
let frames = 0;

// 1回の測定。draw(t, k): そのコマの画像。返り値: 方法ごとの回数(出さない時は null)
function trial(draw) {
  const runs = Object.entries(METHODS).map(([name, make]) => [name, make()]);
  for (let k = 0; k < SEC * FPS; k++) {
    const t = k / FPS, gray = blur(draw(t, k), W, H);
    frames++;
    for (const [name, run] of runs) { const from = performance.now(); run.add(t, gray, false); spent[name] += performance.now() - from; }
  }
  return Object.fromEntries(runs.map(([name, run]) => { const from = performance.now(), r = run.result(); spent[name] += performance.now() - from; return [name, r?.avg?.ok ? r.avg.bpm : null]; }));
}

const wave = (bpm, a, phase = 0) => (t) => a * Math.sin((2 * Math.PI * bpm * t) / 60 + phase);
const RATES = [8, 12, 15, 18, 24];
// 模様の映像。o(t): その時刻の、ずれと明るさ
const picture = (seed, { amp = 60, noise = 3 } = {}, o = () => ({})) => {
  const tex = makeTexture(7 + seed, 6, amp);
  return (t, k) => tex.render(W, H, { noise, seed: seed * 100000 + k + 1, ...o(t) });
};
const BREATHING = {
  "模様がはっきり、動き 0.3 画素": (s, bpm, p) => picture(s, {}, (t) => ({ dy: wave(bpm, 0.3, p)(t) })),
  "小さい動き(0.1 画素)": (s, bpm, p) => picture(s, {}, (t) => ({ dy: wave(bpm, 0.1, p)(t) })),
  "模様が薄く、ざらつきが多い": (s, bpm, p) => picture(s, { amp: 8, noise: 8 }, (t) => ({ dy: wave(bpm, 0.3, p)(t) })),
  "明るさも別の速さで変わる": (s, bpm, p) => picture(s, {}, (t) => ({ dy: wave(bpm, 0.3, p)(t), gain: 1 + wave(23, 0.02)(t) })),
  "横の揺れが重なる": (s, bpm, p) => picture(s, {}, (t) => ({ dy: wave(bpm, 0.3, p)(t), dx: wave(23, 0.5)(t) })),
  "下半分だけが動く": (s, bpm, p) => {
    const still = picture(s), moving = picture(s, {}, (t) => ({ dy: wave(bpm, 0.3, p)(t) }));
    return (t, k) => { const a = still(t, k), b = moving(t, k); a.set(b.subarray((H / 2) * W), (H / 2) * W); return a; };
  },
};
const NOTHING = {
  "明るさだけが周期的に変わる": (s) => picture(s, {}, (t) => ({ gain: 1 + wave(10 + (s % 12), 0.01)(t) })),
  "動きがなく、ざらつきだけ": (s) => picture(s),
  "不規則にゆっくり揺れる": (s) => {
    const r = rand(1000 + s), path = [];
    for (let k = 0, v = 0, y = 0; k < SEC * FPS; k++) { v = 0.9 * v + (r() - 0.5) * 0.12; y = 0.98 * y + v; path.push(y); }
    return picture(s, {}, (t) => ({ dy: path[Math.round(t * FPS)] }));
  },
  "縦横に不規則に揺れる": (s) => {
    const make = (seed) => { const r = rand(seed), path = []; for (let k = 0, v = 0, y = 0; k < SEC * FPS; k++) { v = 0.9 * v + (r() - 0.5) * 0.12; y = 0.98 * y + v; path.push(y); } return path; };
    const down = make(1000 + s), side = make(2000 + s);
    return picture(s, {}, (t) => ({ dy: down[Math.round(t * FPS)], dx: side[Math.round(t * FPS)] }));
  },
};

const only = process.argv[2] || "", pick = (table) => Object.entries(table).filter(([label]) => label.includes(only));
const names = Object.keys(METHODS), pad = (s, n) => s + "　".repeat(Math.max(0, n - [...s].length));
console.log("\n呼吸がある: 10回のうち、±1 回/分で当てた回数(かっこ内は、違う数字を出した回数)");
console.log(pad("条件", 17) + names.map((n) => pad(n, 8)).join(""));
for (const [label, make] of pick(BREATHING)) {
  const hit = Object.fromEntries(names.map((n) => [n, 0])), wrong = { ...hit };
  for (let s = 1; s <= 10; s++) {
    const bpm = RATES[(s - 1) % RATES.length], got = trial(make(s, bpm, s));
    for (const n of names) if (got[n] !== null) Math.abs(got[n] - bpm) <= 1 ? hit[n]++ : wrong[n]++;
  }
  console.log(pad(label, 17) + names.map((n) => pad(hit[n] + (wrong[n] ? "(" + wrong[n] + ")" : ""), 8)).join(""));
}
console.log("\n呼吸がない: 20回のうち、誤って回数を出した回数(少ないほどよい)");
console.log(pad("条件", 17) + names.map((n) => pad(n, 8)).join(""));
for (const [label, make] of pick(NOTHING)) {
  const given = Object.fromEntries(names.map((n) => [n, 0]));
  for (let s = 1; s <= 20; s++) { const got = trial(make(s)); for (const n of names) if (got[n] !== null) given[n]++; }
  console.log(pad(label, 17) + names.map((n) => pad(String(given[n]), 8)).join(""));
}
console.log("\n計算の時間(このPCの node。15秒の測定 1回あたり): " + names.map((n) => n + " " + Math.round((spent[n] / frames) * SEC * FPS) + " ms").join(" / "));
