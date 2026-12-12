// node moved_test.mjs
import { MOVED, movedData, movedLine } from "./moved.mjs";
import { createTracker } from "./track.mjs";
let failures = 0;
const check = (name, ok, info = "") => { console.log((ok ? "OK " : "NG ") + name + (info ? "  (" + info + ")" : "")); if (!ok) failures++; };
const make = (f) => Array.from({ length: 300 }, (_, i) => ({ t: 5 + i / 10, step: 0.2, lostShare: 0, shift: 0.02, moved: false, away: false, jumped: false, mostlyLost: false, ...f(i) }));

check("V1 しきい値は、点の動き 1.5 画素、見失い 50%、顔のずれ 0.25、除いた時間 25%", MOVED.step === 1.5 && MOVED.lost === 0.5 && MOVED.shift === 0.25 && MOVED.total === 0.25);
const still = movedData(make(() => ({})));
check("V2 動きがなければ、除いた所はない", still.spans.length === 0 && still.ratio === 0 && !still.over && still.t[0] === 0);
const one = movedData(make((i) => (i === 100 ? { step: 3, jumped: true, moved: true } : {})));
check("V3 1コマだけ動くと、前後1秒(約2秒)を除く", one.spans.length === 1 && Math.abs(one.spans[0][0] - 9) < 0.11 && Math.abs(one.spans[0][1] - 11) < 0.11 && one.ratio > 0.06 && one.ratio < 0.08 && !one.over, JSON.stringify([one.spans, one.ratio]));
const many = movedData(make((i) => (i % 40 === 0 ? { jumped: true, moved: true } : {})));
check("V4 4秒ごとに1回動くだけで、25% を超える。文に原因が出る", many.over && /除いた時間 [45]\d%\(上限 25% を超えた\).*点の動き 3%、見失い 0%、顔のずれ 0%/.test(movedLine("首", many)), movedLine("首", many));
{
  const W = 160, H = 120, noise = (x, y) => { const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return s - Math.floor(s); };
  const image = (dx) => { const g = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) g[y * W + x] = 255 * noise(Math.floor((x - dx) / 4), Math.floor(y / 4)); return g; };
  const tracker = createTracker(image(0), W, H), small = tracker.update(image(1)), big = tracker.update(image(4));
  check("V5 追跡が、1コマの動きの量と、見失いの割合を返す(1画素は通る、3画素は超える)", Math.abs(small.step - 1) < 0.3 && !small.jumped && Math.abs(big.step - 3) < 0.4 && big.jumped && big.lostShare >= 0 && big.lostShare <= 1, JSON.stringify([small.step, big.step, big.lostShare]));
}
console.log(failures ? "\n失敗: " + failures : "\nすべて OK");
process.exit(failures ? 1 : 0);
