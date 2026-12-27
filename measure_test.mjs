// measure_test.mjs — 測定の部品の試験。  実行: node measure_test.mjs
import { MEASURE, lineAt, pointFilter, lineWarning, resultText, projectionText, compareText, summaryText, shoulderWaveText, compareShoulder, peakLabel, compareExtra, fixedLabel } from "./measure.mjs";
import { TR, selectPoints, createTracker, blur } from "./track.mjs";
import { makeTexture } from "./test_images.mjs";

const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const line = [{ x: 100, y: 200 }, { x: 150, y: 240 }, { x: 200, y: 200 }];
check("M1 線の高さ: 間は直線でつなぎ、外は端の高さ。線がなければ null", lineAt(line, 125) === 220 && lineAt(line, 175) === 220 && lineAt(line, 50) === 200 && lineAt(line, 300) === 200 && lineAt(null, 1) === null && lineAt([], 1) === null);
const box = { x: 120, y: 200, w: 60, h: 60 }, cut = { x: 106, y: 186, w: 88, h: 88 };
const f = pointFilter(box, cut, line);
check("M2 点は、枠の中で、線より上だけ", f(150 - cut.x, 230 - cut.y) && !f(150 - cut.x, 245 - cut.y) && !f(110 - cut.x, 202 - cut.y) && !f(150 - cut.x, 190 - cut.y));
check("M3 線がない時は、枠の中なら使う", pointFilter(box, cut, null)(150 - cut.x, 255 - cut.y));
{
  const W = cut.w, H = cut.h, img = blur(makeTexture(3, 5, 50).render(W, H), W, H);
  const opt = { ...TR, ...MEASURE, accept: f };
  const pts = selectPoints(img, W, H, opt), tr = createTracker(img, W, H, opt);
  const ok = (p) => f(p.x, p.y);
  check("M4 点の選び方に条件を付けると、条件に合う点だけが選ばれて、追える", pts.length >= MEASURE.minPoints && pts.every(ok) && tr.count === pts.length && selectPoints(img, W, H, { ...TR, ...MEASURE }).some((p) => !ok(p)), pts.length + " 点");
}
check("M5 注意の文: 線がない、点線、実線", /線がない/.test(lineWarning(null, false)) && /点線/.test(lineWarning(line, false)) && lineWarning(line, true) === "");
{
  const a = resultText({ count: 10, proj: { ok: true, bpm: 15.04 } }), b = resultText({ count: 6, proj: { ok: false, rough: 11.4, wave: [1], message: "波の周期が、はっきりしません" } }), c = resultText({ count: 2, proj: null });
  check("M6 結果の文: 判定、参考(理由)、帯が少ない", a.main === "15.0(判定)" && /使った帯 10 本/.test(a.note) && b.main === "11.4(参考)" && /理由: 波の周期が、はっきりしません/.test(b.note) && c.main === "測れません" && /帯が少なすぎます/.test(c.note) && resultText(null).main === "—", JSON.stringify([a, b, c]));
}
{
  const res = (o = {}) => ({ ok: true, bpm: 15.04, message: "", wave: [1], reference: false, quality: { used: 8, halfA: 15, halfB: 15, moved: 0.1, unfiltered: false }, ...o });
  const idle = projectionText(null), few = projectionText(2), wait = projectionText(10), good = projectionText(10, res({ avg: { ok: true, bpm: 15 } }));
  const live = projectionText(10, res()), ref = projectionText(10, res({ ok: false, rough: 8.25, reference: true, quality: { used: 0, moved: 1, unfiltered: true } }));
  const none = projectionText(10, res({ ok: false, wave: [] }));
  check("M7 縦の射影の欄の文: 測定前、帯が少ない、待ち、回数と状況、途中、参考、作れない", idle === "測定していません" && /少なすぎます\(2 本/.test(few) && /対象の帯 10 本。/.test(wait) && /^今の判定: 15\.0\(判定\)。スペクトル平均/.test(good) && /周期のはっきりした動き 8 本/.test(good) && /^対象の帯 10 本 \//.test(live) && /^参考\(灰色\): ほとんどの区間/.test(ref) && /^波を作れません/.test(none), JSON.stringify([idle, few, wait, good, live, ref, none]));
}
{
  const last = { neck: { result: { ok: true, bpm: 15.04, avg: { ok: false, rough: 9.96 } }, pyr: null }, notch: { result: { ok: false, rough: null, wave: [], avg: { ok: true, bpm: 12 } }, pyr: { ok: true, bpm: 20, avg: null } } };
  const t = [compareText(null, "result", "now"), compareText(last, "result", "now"), compareText(last, "result", "avg"), compareText(last, "pyr", "now"), compareText(last, "pyr", "avg")];
  check("M10 比較の表のマス: 判定、参考、測れません、未測定", t[0] === "—" && t[1] === "首 15.0(判定)\n上窩 測れません" && t[2] === "首 10.0(参考)\n上窩 12.0(判定)" && t[3] === "首 測れません\n上窩 20.0(判定)" && t[4] === "首 測れません\n上窩 測れません", JSON.stringify(t));
}
{
  const result = { ok: true, bpm: 12, wave: [1], quality: {}, sine: { ok: false, rough: 11.4 } };
  const last = { neck: { result }, notch: { result: { ok: false, rough: null, wave: [], sine: { ok: false, rough: null } } } };
  const t = [compareText(last, "result", "sine"), summaryText(result)];
  check("M12 正弦波フィットの表のマスと、まとめの文", t[0] === "首 11.4(参考)\n上窩 測れません" && /正弦波フィット: 11\.4\(参考\)。/.test(t[1]), JSON.stringify(t));
}
{
  const result = { ok: true, bpm: 14, wave: [1], reference: false, quality: { tracked: 20, used: 8, moved: 0, causes: { away: 0, jumped: 0, lost: 0 } }, avg: { ok: false, rough: 13.2 }, sine: { ok: false, rough: 14.1 } };
  const last = { shoulders: { right: result, left: null } };
  const t = [compareShoulder(null, "now"), compareShoulder(last, "now"), compareShoulder(last, "avg"), shoulderWaveText(null), shoulderWaveText(2), shoulderWaveText(25), shoulderWaveText(25, result)];
  check("M13 肩の線の表のマスと、波形の欄の文", t[0] === "—" && t[1] === "右 14.0(判定)\n左 測れません" && t[2] === "右 13.2(参考)\n左 測れません" && t[3] === "測定していません" && /少なすぎます\(2 列\)/.test(t[4]) && /追う列 25 列。/.test(t[5]) && /^今の判定: 14\.0\(判定\)。.*使った列 25 列 \/ 8割以上追えた列 20 列/.test(t[6]), JSON.stringify(t));
}
check("M14 グラフの山の数値: 回/分と Hz。合格でない時は参考。山がなければ空", peakLabel("肩", { ok: true, rough: 14 }) === "肩 14.0回/分(0.23 Hz)" && peakLabel("点", { ok: false, rough: 11.52 }) === "点 11.5回/分(0.19 Hz) 参考" && peakLabel("点", { rough: null }) === "" && peakLabel("点", undefined) === "");
{
  const r = (bpm) => ({ ok: true, bpm, rough: bpm, wave: [1], avg: { ok: false, rough: bpm + 1 } });
  const last = { keys: ["neck"], neck: { result: r(23) }, extras: { nose: { result: r(23) } }, fix: { neck: { result: r(15) }, extras: { nose: r(14) } } };
  const t = [compareText(last, "result", "now"), compareText(last, "result", "avg"), compareExtra(last, "nose", "now"), compareText({ ...last, fix: null }, "result", "now")];
  check("手ぶれ補正がある時は、表の2行目に「(参考)」で並べる", t[0] === "首 23.0(判定)\n首補正 15.0(参考)" && t[1] === "首 24.0(参考)\n首補正 16.0(参考)" && t[2] === "23.0(判定)\n補正 14.0(参考)" && t[3] === "首 23.0(判定)" && fixedLabel({ rough: null }) === "測れません", JSON.stringify(t));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
