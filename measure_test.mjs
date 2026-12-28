// measure_test.mjs — 測定の部品の試験。  実行: node measure_test.mjs
import { MEASURE, lineAt, pointFilter, lineWarning, resultText, waveText, projectionText, bandFilter, circlesFilter, compareText, compareShoulderProj, compareBridgeProj, summaryText, shoulderWaveText, compareShoulder, peakLabel, compareExtra, fixedLabel, rateLabel, nodText } from "./measure.mjs";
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
  const a = resultText({ count: 12, result: { ok: true, bpm: 15.04 } }), b = resultText({ count: 8, result: { ok: false, rough: 11.4, wave: [1], message: "波の周期が、はっきりしません" } }), c = resultText({ count: 2, result: null });
  check("M6 結果の文: 判定、参考(理由)、点が少ない", a.main === "15.0(判定)" && /12 個/.test(a.note) && b.main === "11.4(参考)" && /理由: 波の周期が、はっきりしません/.test(b.note) && c.main === "測れません" && /2 個/.test(c.note) && resultText(null).main === "—", JSON.stringify([a, b, c]));
}
{
  const res = (o = {}) => ({ wave: [1, 2], reference: false, duration: 60, quality: { tracked: 20, used: 6, moved: 0.1 }, ...o });
  const idle = waveText(null), few = waveText(3), wait = waveText(30), good = waveText(30, res());
  const ref = waveText(30, res({ reference: true, quality: { tracked: 20, used: 1, moved: 0 } }));
  const lost = waveText(30, res({ wave: [], quality: { tracked: 0, used: 0, moved: 1 } }));
  const moved = waveText(30, res({ wave: [], quality: { tracked: 20, used: 0, moved: 0.9 } }));
  const flat = waveText(30, res({ wave: [], quality: { tracked: 20, used: 0, moved: 0 } }));
  check("M7 波形の欄の文: 測定前、点が少ない、待ち、状況の数、参考、作れない理由", idle === "測定していません" && /点が少なすぎます/.test(few) && /6 秒後/.test(wait) && /使った点 30 個 \/ 8割以上追えた点 20 個 \/ 周期のはっきりした動き 6 本\(4 本以上が必要\)\/ 大きく動いた時間 10%/.test(good) && /^参考\(灰色\)/.test(ref) && /追えた点がありません/.test(lost) && /大きく動いた時間が多すぎます/.test(moved) && /動きが見つかりません/.test(flat), JSON.stringify([good, ref, lost, moved, flat]));
}
{
  const base = { wave: [1], reference: true, duration: 60, quality: { tracked: 5, used: 0, moved: 1, unfiltered: true, causes: { away: 0.97, jumped: 0.12, lost: 0 } } };
  const t = waveText(30, base);
  check("M8 除かずに計算した参考の波の文。大きく動いた時間の内訳は出さない", /^参考\(灰色\): ほとんどの区間/.test(t) && /大きく動いた時間 100%/.test(t) && !t.includes("内訳") && !t.includes("コマの割合"), t);
}
{
  const res = (o = {}) => ({ ok: true, bpm: 15.04, message: "", wave: [1], reference: false, quality: { used: 8, halfA: 15, halfB: 15, moved: 0.1, unfiltered: false }, ...o });
  const idle = projectionText(null), few = projectionText(2), wait = projectionText(10), good = projectionText(10, res({ avg: { ok: true, bpm: 15 } }));
  const ref = projectionText(10, res({ ok: false, rough: 8.25, reference: true, quality: { used: 0, moved: 1, unfiltered: true } }));
  check("M9 縦の射影の欄の文: 測定前、帯が少ない、待ち、回数と状況、参考", idle === "測定していません" && /少なすぎます\(2 本/.test(few) && /対象の帯 10 本。/.test(wait) && /^今の判定: 15\.0\(判定\)。スペクトル平均/.test(good) && /参考\(灰色\): ほとんどの区間/.test(ref), JSON.stringify([idle, few, wait, good, ref]));
}
{
  const band = { line: [{ x: 200, y: 310 }, { x: 100, y: 300 }], half: 10 }, f2 = bandFilter(band, { x: 90, y: 280 });
  check("M15 肩の帯の中だけを使う(線の並びが逆でもよい)", f2(150 - 90, 305 - 280) && !f2(150 - 90, 320 - 280) && !f2(150 - 90, 290 - 280) && !f2(95 - 90, 300 - 280) && !f2(205 - 90, 310 - 280));
  const g = circlesFilter([{ x: 50, y: 40, r: 5 }, { x: 52, y: 70, r: 5 }], { x: 20, y: 20 });
  check("M16 鼻すじは、円をまとめて囲む四角の中を使う", g(30, 30) && g(25, 15) && !g(10, 30) && !g(30, 60) && !g(40, 30));
}
{
  const r = (bpm) => ({ ok: true, bpm, rough: bpm, wave: [1], avg: { ok: false, rough: bpm + 1 } });
  const last = { sides: ["right", "left"], sideProj: { right: r(14), left: null }, bridgeProj: r(16), extras: { bridge: {} }, fix: { extras: { rightProj: r(15) } } };
  const t = [compareShoulderProj(last, "now"), compareShoulderProj(null, "now"), compareBridgeProj(last, "avg"), compareBridgeProj(null, "now"), compareBridgeProj({ extras: { bridge: {} } }, "now")];
  check("M17 肩と鼻すじの射影の表のマス", t[0] === "右 14.0(判定)\n右補正 15.0(参考)\n左 測れません" && t[1] === "—" && t[2] === "17.0(参考)" && t[3] === "—" && t[4] === "測れません", JSON.stringify(t));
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
  const last = { keys: ["neck"], neck: { result: r(23) }, extras: { bridge: { result: r(23) } }, fix: { neck: { result: r(15) }, extras: { bridge: r(14) } } };
  const t = [compareText(last, "result", "now"), compareText(last, "result", "avg"), compareExtra(last, "bridge", "now"), compareText({ ...last, fix: null }, "result", "now")];
  check("手ぶれ補正がある時は、表の2行目に「(参考)」で並べる", t[0] === "首 23.0(判定)\n首補正 15.0(参考)" && t[1] === "首 24.0(参考)\n首補正 16.0(参考)" && t[2] === "23.0(判定)\n補正 14.0(参考)" && t[3] === "首 23.0(判定)" && fixedLabel({ rough: null }) === "測れません", JSON.stringify(t));
}
{
  const r = { ok: false, fast: true, rough: 6.6, wave: [1], reason: "none", message: "x" };
  const t = [rateLabel(r), peakLabel("首", r), resultText({ count: 9, result: r }).main, nodText(r)];
  check("M18 速い時は、どの表示も「40回以上」で、6回などの数は出さない", t[0] === "40回以上" && t[1] === "首 40回以上" && t[2] === "40回以上" && t[3] === "鼻先との差: 40回以上", JSON.stringify(t));
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
