// app_smoke_test.mjs — 画面の試験(ヘッドレス Edge + 偽のカメラ)。本物の映像は、使わない。
//   偽のカメラ = まだら模様(画面の左半分は濃い模様、右半分は、ごく薄い模様)
//   A. 本物の顔の部品が読み込めて、動くか(偽の映像には顔が無い)
//   B. 作り物の顔の点(?fake=1)で、範囲と特徴点の表示を確かめる
//   実行: node app_smoke_test.mjs     ポート: 8790(静的サーバ)、9347(Edge の遠隔操作)
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeTexture } from "./test_images.mjs";
import { makeFace } from "./test_face.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const HTTP_PORT = 8790, CDP_PORT = 9347;
const BASE = "http://127.0.0.1:" + HTTP_PORT + "/";
const EDGE = process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".task": "application/octet-stream" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname);
  const file = path.join(ROOT, name === "/" ? "index.html" : name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(HTTP_PORT, "127.0.0.1", r));

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "breath2_smoke_"));
const Y4M = path.join(profile, "fake_camera.y4m");
{
  const W = 640, H = 480, frames = 10, dark = makeTexture(7, 6, 60), faint = makeTexture(11, 6, 5);
  const parts = [Buffer.from("YUV4MPEG2 W" + W + " H" + H + " F30:1 Ip A1:1 C420jpeg\n")], uv = Buffer.alloc((W / 2) * (H / 2), 128);
  const a = dark.render(W, H), b = faint.render(W, H), y = Buffer.alloc(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) y[j * W + i] = Math.max(0, Math.min(255, Math.round((i < W / 2 ? a : b)[j * W + i])));
  for (let f = 0; f < frames; f++) parts.push(Buffer.from("FRAME\n"), y, uv, uv);
  fs.writeFileSync(Y4M, Buffer.concat(parts));
}
const edge = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-file-for-fake-video-capture=" + Y4M,
  "--remote-debugging-port=" + CDP_PORT, "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
async function cleanup() {
  try { execSync("taskkill /PID " + edge.pid + " /T /F", { stdio: "ignore" }); } catch {}
  server.closeAllConnections?.(); server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

try {
  let targets = null;
  for (let i = 0; i < 60 && !targets; i++) { try { targets = await (await fetch("http://127.0.0.1:" + CDP_PORT + "/json")).json(); } catch { await sleep(250); } }
  if (!targets) throw new Error("Edge に、つながりません");
  const page = targets.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const pageErrors = []; const hosts = new Set();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === "Network.requestWillBeSent") { try { const u = new URL(d.params.request.url); if (u.protocol === "http:" || u.protocol === "https:") hosts.add(u.host); } catch {} }
    if (d.method === "Runtime.exceptionThrown") pageErrors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text).split("\n")[0]);
    // MediaPipe の情報・警告の記録(INFO: や I・W で始まる行)は、エラーではない
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error" && !(d.params.args[0] && /^(INFO:|[IW]\d{4} \d\d:\d\d:)/.test(String(d.params.args[0].value ?? "")))) pageErrors.push("console.error: " + d.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") pageErrors.push("log: " + d.params.entry.text.slice(0, 200));
  };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.result.exceptionDetails) throw new Error("評価エラー: " + expression + " → " + JSON.stringify(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text)); return r.result.result.value; };
  const waitFor = async (expression, what, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expression)) return true; } catch {} await sleep(100); } throw new Error("時間切れ: " + what); };
  await send("Runtime.enable"); await send("Page.enable"); await send("Network.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    window.__face = null;
    if (location.search.includes("fake=1")) window.__FACE_FAKE__ = { detectForVideo() { return { faceLandmarks: window.__face ? [window.__face] : [] }; } };
    if (location.search.includes("gum=deny")) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("deny"), { name: "NotAllowedError" }));
  ` });
  const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).textContent`);
  const st = () => ev("window.__breath2()");
  const load = async (query = "") => { await send("Page.navigate", { url: BASE + query }); await sleep(200); await waitFor(`document.readyState === "complete" && !!window.__breath2`, "読み込み"); };

  // ---- A. 本物の顔の部品 ----
  await load();
  await waitFor(`document.getElementById("video").videoWidth > 0`, "偽のカメラの映像");
  await waitFor(`/顔の部品の準備ができました/.test(document.getElementById("status").textContent)`, "顔の部品の読み込み", 60000);
  check("A1 本物の顔の部品(MediaPipe)が読み込めて、カメラが映る", /カメラが映っています\(640 × 480\)/.test(await text("#status")), await text("#status"));
  await waitFor(`document.getElementById("guide").textContent.includes("顔が見つかりません")`, "顔なしの案内");
  await sleep(1500);
  const a = await st();
  check("A2 顔の無い映像では、範囲も点も出ない", a.area === null && a.points === null && (await text("#counts")) === "点: —", JSON.stringify(a).slice(0, 200));

  // ---- B. 作り物の顔 ----
  await load("?fake=1");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備");
  const F = { w: 640, h: 480 };
  const setFace = (o) => ev(`window.__face = ${o ? JSON.stringify(makeFace({ frame: F, ...o })) : "null"}; true`);
  await setFace({ cx: 320, top: 50, h: 160, w: 120 });
  await waitFor(`window.__breath2().points?.length > 20`, "点の表示");
  await sleep(500);
  const b = await st();
  check("B1 首のあたりの範囲が、あごの下に出る(幅 132、高さ 176)", Math.abs(b.area.w - 132) < 1 && Math.abs(b.area.h - 176) < 1 && Math.abs(b.area.x + b.area.w / 2 - 320) < 1 && b.area.y >= 210 && b.area.y < 220, JSON.stringify(b.area));
  check("B2 特徴点が、範囲の中に出る", b.points.length > 20 && b.points.length <= 150 && b.points.every((p) => p.x >= 0 && p.x <= b.box.w && p.y >= 0 && p.y <= b.box.h), b.points.length + " 点");
  check("B3 点の数と内訳、案内の文が出る", new RegExp("点: " + b.counts.total + " 個").test(await text("#counts")) && /首のあたりに、点が \d+ 個あります/.test(await text("#guide")), (await text("#counts")) + " / " + (await text("#guide")));
  check("B4 動かない模様では、点を見失わない", b.counts.lost <= 2, JSON.stringify(b.counts));
  const drawn = await ev(`(() => { const c = document.getElementById("overlay"), s = window.__breath2(); const d = c.getContext("2d"); let n = 0; for (const p of s.points) { const q = d.getImageData(Math.round(s.box.x + p.x), Math.round(s.box.y + p.y), 1, 1).data; if (q[3] > 150) n++; } return n / s.points.length; })()`);
  check("B5 点が、画面に描かれている", drawn > 0.9, String(drawn));

  const slide = (v) => ev(`(() => { const s = document.getElementById("slider"); s.value = ${v}; s.dispatchEvent(new Event("input")); return window.__breath2(); })()`);
  const hi = await slide(0), lo = await slide(100);
  check("B6 つまみを右にすると、弱い模様の点が増える", lo.counts.total > hi.counts.total + 5 && lo.counts.weak > hi.counts.weak && Math.abs(lo.minScore - 0.1) < 1e-6 && Math.abs(hi.minScore - 5) < 1e-6, JSON.stringify([hi.counts, lo.counts]));
  check("B7 下限の数字が表示される", /下限: 0\.10/.test(await text("#threshold")), await text("#threshold"));
  await slide(54);

  // 3秒ごとの選び直し
  const first = await ev(`window.__breath2().points.length`);
  check("B8 点が出続ける(3秒をこえても)", await sleep(3500).then(async () => (await st()).points.length > 20), String(first));

  await ev(`document.getElementById("pause").click(); true`);
  const p1 = await st();
  await setFace({ cx: 450, top: 40, h: 160, w: 120 });
  await sleep(700);
  const p2 = await st();
  check("B9 「止める」で、映像と点が止まる(顔の点を変えても、動かない)", p1.paused && (await ev(`document.getElementById("video").paused`)) && JSON.stringify(p1.points) === JSON.stringify(p2.points) && /止めています/.test(await text("#guide")) && (await text("#pause")) === "再開");
  const p3 = await slide(0);
  check("B10 止めている時も、つまみで点を選び直せる", p3.paused && p3.counts.total < p2.counts.total, JSON.stringify([p2.counts.total, p3.counts.total]));
  await slide(54);
  await ev(`document.getElementById("pause").click(); true`);
  await waitFor(`!window.__breath2().paused && window.__breath2().area && Math.abs(window.__breath2().area.x + window.__breath2().area.w / 2 - 450) < 2 && Math.abs(window.__breath2().box.x - window.__breath2().area.x) < 12`, "再開して追従");
  check("B11 「再開」で動き出し、範囲と点が顔に追従する", (await text("#pause")) === "止める");

  await setFace({ cx: 320, top: 250, h: 160, w: 120 });
  await waitFor(`document.getElementById("guide").textContent.includes("画面の外")`, "画面の外の案内");
  check("B12 首の下が画面の外の時は、案内が出る", true);
  await setFace(null);
  await waitFor(`document.getElementById("guide").textContent.includes("顔が見つかりません") && window.__breath2().points === null`, "顔が消える");
  check("B13 顔が無くなると、範囲と点が消える", true);

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  check("B14 幅 390 でも、横にはみ出さない", (await ev(`document.documentElement.scrollWidth`)) <= 390, String(await ev(`document.documentElement.scrollWidth`)));

  await load("?gum=deny&fake=1");
  await waitFor(`/許可されていません/.test(document.getElementById("status").textContent)`, "許可なしの文");
  check("C1 カメラが許可されない時は、理由が出て、「止める」は押せない", await ev(`document.getElementById("pause").disabled`));
  check("C2 外部への通信がない", [...hosts].every((h) => h === "127.0.0.1:" + HTTP_PORT), [...hosts].join(" "));
  check("C3 画面のエラーがない", pageErrors.length === 0, pageErrors.join(" | "));
} catch (e) {
  check("試験が、最後まで進む", false, e.message);
} finally {
  await cleanup();
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
