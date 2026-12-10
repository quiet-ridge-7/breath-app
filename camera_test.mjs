// camera_test.mjs — カメラへの頼み方と、結果の文の試験。  実行: node camera_test.mjs
import { WIDE_VIDEO, useWide, widestZoom, shapeName, cameraText } from "./camera.mjs";
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
// mode: ok / mixed(形とズームを一緒に渡せない)/ refuse(断る)/ ignore(受けるが変えない)
const fake = (now, min, max, mode = "ok") => { const t = { calls: [], now, getCapabilities: () => (min === null ? {} : { zoom: { min, max } }), getSettings: () => ({ zoom: t.now }), applyConstraints: async (c) => { t.calls.push(c); if (mode === "refuse" || (mode === "mixed" && c.width)) throw new Error("x"); if (mode !== "ignore") t.now = c.advanced[0].zoom; } }; return t; };
check("K1 スマホは広く、PC は今までどおり。アドレスの指定が優先", useWide(null, true) && !useWide(null, false) && useWide("wide", false) && !useWide("old", true));
check("K2 4:3 の内側カメラを頼む", WIDE_VIDEO.width.ideal / WIDE_VIDEO.height.ideal === 4 / 3 && WIDE_VIDEO.facingMode.ideal === "user");
let t = fake(1, 0.5, 8), z = await widestZoom(t);
check("K3 最小のズームにする。形の頼みも、一緒に渡す", z.now === 0.5 && t.calls.length === 1 && t.calls[0].height.ideal === 960, JSON.stringify([z, t.calls]));
t = fake(1, 1, 8); z = await widestZoom(t);
check("K4 もう最小なら、何もしない", z.now === 1 && t.calls.length === 0);
t = fake(2, 1, 8, "mixed"); z = await widestZoom(t);
check("K5 一緒に渡せない時は、ズームだけを渡す", z.now === 1 && t.calls.length === 2 && !t.calls[1].width);
t = fake(2, 1, 8, "refuse"); z = await widestZoom(t);
check("K6 断られても止まらず、実際のズームを返す", z.now === 2);
t = fake(2, 1, 8, "ignore"); z = await widestZoom(t);
check("K7 受けたのに変わらない時も、実際のズームを返す", z.now === 2);
check("K8 ズームのないカメラ、調べる機能のないブラウザーは null", (await widestZoom(fake(undefined, null, null))) === null && (await widestZoom({})) === null);
check("K9 形の名前は、縦でも横でも同じ", shapeName(960, 1280) === "4:3" && shapeName(640, 480) === "4:3" && shapeName(720, 1280) === "16:9" && /1\.00 倍/.test(shapeName(900, 900)));
check("K10 文: 大きさ、形、ズームの範囲", cameraText(960, 1280, true, { min: 1, max: 7.999, now: 1 }) === "映像: 960 × 1280(4:3) / ズーム: 今 1(範囲 1〜8)", cameraText(960, 1280, true, { min: 1, max: 7.999, now: 1 }));
check("K11 文: 4:3 にならない時、ズームを変えられない時", /4:3 にはなりませんでした/.test(cameraText(720, 1280, true, null)) && /変えられません/.test(cameraText(720, 1280, true, null)) && cameraText(1280, 720, false, undefined) === "映像: 1280 × 720(16:9)" && cameraText(0, 0, true, null) === "");
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
