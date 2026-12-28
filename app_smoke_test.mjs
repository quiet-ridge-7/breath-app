// app_smoke_test.mjs — 画面の試験(ヘッドレス Edge + 偽のカメラ)。本物の映像は、使わない。
//   偽のカメラ = まだら模様(画面の左半分は濃い模様、右半分は、ごく薄い模様)
//   A. 本物の顔の部品が読み込めて、動くか(偽の映像には顔が無い)
//   B. 作り物の顔の点(?fake=1)で、範囲と特徴点の表示を確かめる
//   PERSON=<人物の写真> を付けると、その写真を映像にして、本物の部品3つも試す(写真は保存しない)
//   実行: node app_smoke_test.mjs            全部(組に分けて、1つずつ)。JOBS=3 などで同時に流せるが、
//         映像の処理が遅くなって(3組で毎秒約18コマ→約5コマ)、誤った NG が出る
//         node app_smoke_test.mjs 測定 手ぶれ   その組だけ(組の名前は GROUPS)。all なら、全部を順番に
//   ふだんは、直した所の組だけを流す
//   ポートは、空いている番号を自動で使う
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeTexture } from "./test_images.mjs";
import { makeFace } from "./test_face.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

// ---- 組に分けて、同時に流す ----
const GROUPS = ["手ぶれ", "測定", "肩", "鼻", "画面", "肩の動き", "枠"];   // 時間のかかる組から先に始める
const args = process.argv.slice(2), unknown = args.filter((a) => a !== "all" && !GROUPS.includes(a));
if (unknown.length) { console.log("知らない組: " + unknown.join(" ") + "(使えるのは " + GROUPS.join(" ") + " all)"); process.exit(2); }
if (args.length !== 1 && !args.includes("all")) {
  const jobs = Math.max(1, Number(process.env.JOBS) || 1), queue = GROUPS.filter((g) => !args.length || args.includes(g)), began = Date.now();
  let ok = 0, ng = 0, broken = 0;
  const runOne = (group) => new Promise((resolve) => {
    const from = Date.now(), child = spawn(process.execPath, [fileURLToPath(import.meta.url), group], { env: process.env });
    const chunks = [];
    child.stdout.on("data", (d) => chunks.push(d)); child.stderr.on("data", (d) => chunks.push(d));
    child.on("close", (code) => {
      const out = Buffer.concat(chunks).toString("utf8"), lines = out.split("\n");
      console.log("\n== " + group + "(" + Math.round((Date.now() - from) / 1000) + " 秒)\n" + out.trimEnd());
      ok += lines.filter((l) => l.startsWith("OK ")).length; ng += lines.filter((l) => l.startsWith("NG ")).length;
      if (code !== 0) broken++;
      resolve();
    });
  });
  await Promise.all(Array.from({ length: jobs }, async () => { while (queue.length) await runOne(queue.shift()); }));
  console.log("\n合計 OK " + ok + " / NG " + ng + " / " + Math.round((Date.now() - began) / 1000) + " 秒" + (broken ? "\n失敗した組: " + broken : "\nすべて OK"));
  process.exit(broken ? 1 : 0);
}
const want = (group) => args.includes("all") || args.includes(group);
const EDGE = process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".wasm": "application/wasm", ".task": "application/octet-stream" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };

const server = http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (name === "/__person" && process.env.PERSON) { res.writeHead(200, { "Content-Type": "image/jpeg" }); res.end(fs.readFileSync(process.env.PERSON)); return; }
  const file = path.join(ROOT, name === "/" ? "index.html" : name);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
  res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const HTTP_PORT = server.address().port, BASE = "http://127.0.0.1:" + HTTP_PORT + "/";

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
  "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"], { stdio: "ignore" });
async function cleanup() {
  try { execSync("taskkill /PID " + edge.pid + " /T /F", { stdio: "ignore" }); } catch {}
  // Edge は、起動した物と別の番号で動き続けることがある。この試験の一時フォルダを使っている物だけを止める
  try { execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='msedge.exe'\\" | Where-Object { $_.CommandLine -like '*${path.basename(profile)}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"`, { stdio: "ignore" }); } catch {}
  server.closeAllConnections?.(); server.close();
  await sleep(500);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}

try {
  let targets = null, CDP_PORT = 0;
  for (let i = 0; i < 120 && !CDP_PORT; i++) { try { CDP_PORT = Number(fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]); } catch {} if (!CDP_PORT) await sleep(250); }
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
    if (location.protocol === "http:" && !location.search.includes("keep=1")) localStorage.clear();   // 測る位置の設定を、試験ごとに最初に戻す
    if (location.search.includes("fake=1")) window.__FACE_FAKE__ = { detectForVideo() { return { faceLandmarks: window.__face ? [window.__face] : [] }; } };
    if (location.search.includes("gum=breath")) navigator.mediaDevices.getUserMedia = () => {
      // 肌の色の模様(上)と青い服の模様(下)が、縦に 15回/分で ±0.8 画素ゆれる映像
      const make = (rgb, seed) => { const t = document.createElement("canvas"); t.width = 640; t.height = 500; const g = t.getContext("2d"); let s = seed; for (let j = 0; j < 500; j += 5) for (let i = 0; i < 640; i += 5) { s = (s * 16807) % 2147483647; const k = 0.75 + (s % 1000) / 2000; g.fillStyle = "rgb(" + rgb.map((v) => Math.round(Math.min(255, v * k))).join(",") + ")"; g.fillRect(i, j, 5, 5); } return t; };
      const skin = make([200, 150, 125], 11), cloth = make([50, 60, 90], 23);
      const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d");
      const draw = () => { const dy = 0.8 * Math.sin((2 * Math.PI * performance.now() * (Number(new URLSearchParams(location.search).get("bpm")) || 15)) / 60000); x.drawImage(skin, 0, dy - 10); x.save(); x.beginPath(); x.moveTo(0, 189 + dy); x.lineTo(320, 285 + dy); x.lineTo(640, 189 + dy); x.lineTo(640, 480); x.lineTo(0, 480); x.clip(); x.drawImage(cloth, 0, dy - 10); x.restore(); };
      draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    if (/gum=(collar|beige|gray|plain)/.test(location.search)) navigator.mediaDevices.getUserMedia = () => { const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d"); const draw = () => { const kind = /gum=(\\w+)/.exec(location.search)[1]; x.fillStyle = kind === "gray" || kind === "plain" ? "#b4b4b4" : "rgb(200,150,125)"; x.fillRect(0, 0, 640, 480); if (kind === "gray" || kind === "plain") { x.fillStyle = "rgb(200,150,125)"; x.fillRect(220, 20, 200, 185); } if (kind !== "plain") { x.fillStyle = kind === "beige" ? "rgb(165,125,105)" : kind === "gray" ? "#3c3c3c" : "rgb(50,60,90)"; x.beginPath(); x.moveTo(0, 174); x.lineTo(320, 270); x.lineTo(640, 174); x.lineTo(640, 480); x.lineTo(0, 480); x.fill(); } }; draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    // 肩の線の試験: 明るい背景、肌の顔と首、暗い服(肩はなだらかに下がる)
    window.__truth = (x) => 300 + Math.max(0, Math.abs(x - 320) - 60) * 0.35;
    if (location.search.includes("gum=shoulder")) navigator.mediaDevices.getUserMedia = () => { const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d"); const draw = () => { const dy = location.search.includes("move=1") ? 1.2 * Math.sin((2 * Math.PI * performance.now()) / 4000) : 0; x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#d2ccc4"; x.fillRect(0, 0, 640, 480); x.fillStyle = "rgb(200,150,125)"; x.beginPath(); x.ellipse(320, 150, 62, 85, 0, 0, 2 * Math.PI); x.fill(); x.fillRect(270, 190, 100, 130); x.fillStyle = "#2a2f45"; x.setTransform(1, 0, 0, 1, 0, dy); x.beginPath(); x.moveTo(0, window.__truth(0)); for (let i = 0; i <= 640; i += 4) x.lineTo(i, window.__truth(i)); x.lineTo(640, 480); x.lineTo(0, 480); x.fill(); }; draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    // 手ぶれの試験: 模様のある背景。肩は 15回/分で呼吸し、画面の全体が 23回/分でゆれる
    if (location.search.includes("gum=shake")) navigator.mediaDevices.getUserMedia = () => { const t = document.createElement("canvas"); t.width = 720; t.height = 560; const g = t.getContext("2d"); let s = 17; for (let j = 0; j < 560; j += 12) for (let i = 0; i < 720; i += 12) { s = (s * 16807) % 2147483647; const v = 150 + (s % 90); g.fillStyle = "rgb(" + v + "," + v + "," + v + ")"; g.fillRect(i, j, 12, 12); }
      const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d"); const draw = () => { const now = performance.now(), dy = 1.2 * Math.sin((2 * Math.PI * now) / 4000), p = (2 * Math.PI * now * 23) / 60000, hx = 2 * Math.sin(p * 0.7), hy = 3 * Math.sin(p); x.setTransform(1, 0, 0, 1, hx, hy); x.drawImage(t, -40, -40); x.fillStyle = "rgb(200,150,125)"; x.beginPath(); x.ellipse(320, 150, 62, 85, 0, 0, 2 * Math.PI); x.fill(); x.fillRect(270, 190, 100, 130); x.fillStyle = "#2a2f45"; x.setTransform(1, 0, 0, 1, hx, hy + dy); x.beginPath(); x.moveTo(-20, window.__truth(-20)); for (let i = -20; i <= 660; i += 4) x.lineTo(i, window.__truth(i)); x.lineTo(660, 500); x.lineTo(-20, 500); x.fill(); }; draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    // 手ぶれの試験(枠と鼻): 模様のある背景と、模様のある肌と服。体は 15回/分で呼吸し、画面の全体が 上下 23回/分、左右 32回/分でゆれる
    if (location.search.includes("gum=steady")) navigator.mediaDevices.getUserMedia = () => {
      const make = (rgb, size, seed) => { const t = document.createElement("canvas"); t.width = 720; t.height = 560; const g = t.getContext("2d"); let s = seed; for (let j = 0; j < 560; j += size) for (let i = 0; i < 720; i += size) { s = (s * 16807) % 2147483647; const k = 0.7 + (s % 1000) / 1700; g.fillStyle = "rgb(" + rgb.map((v) => Math.round(Math.min(255, v * k))).join(",") + ")"; g.fillRect(i, j, size, size); } return t; };
      const back = make([170, 170, 170], 12, 17), skin = make([200, 150, 125], 5, 11), cloth = make([50, 60, 90], 5, 23);
      const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d");
      const draw = () => { const now = performance.now(), dy = 1.2 * Math.sin((2 * Math.PI * now) / 4000), p = (2 * Math.PI * now * 23) / 60000, hx = 2 * Math.sin(p * 1.4), hy = 3 * Math.sin(p);
        x.setTransform(1, 0, 0, 1, hx, hy); x.drawImage(back, -40, -40); x.setTransform(1, 0, 0, 1, hx, hy + dy);
        x.save(); x.beginPath(); x.rect(262, 70, 116, 260); x.clip(); x.drawImage(skin, -40, -40); x.restore();
        x.save(); x.beginPath(); x.moveTo(-20, window.__truth(-20)); x.lineTo(260, 300); x.lineTo(380, 300); x.lineTo(660, window.__truth(660)); x.lineTo(660, 500); x.lineTo(-20, 500); x.closePath(); x.clip(); x.drawImage(cloth, -40, -40); x.restore(); };
      draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    if (location.search.includes("seg=fake")) window.__SEG_FAKE__ = () => { const w = 256, h = 144, data = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = ((i + 0.5) * 640) / w, y = ((j + 0.5) * 480) / h; data[j * w + i] = y >= window.__truth(x) + 5 || (Math.abs(x - 320) < 62 && y > 60) ? 0.95 : 0.05; } return { data, w, h }; };
    // 鼻翼の試験: 肌の色の模様。全体(頭)が縦に 24回/分、鼻翼のまわりだけが外へ 15回/分で動く。鼻翼は (299.6, 186.4) と (340.4, 186.4)
    if (location.search.includes("gum=nose")) navigator.mediaDevices.getUserMedia = () => {
      const t = document.createElement("canvas"); t.width = 660; t.height = 500; const g = t.getContext("2d"); let s = 11;
      for (let j = 0; j < 500; j += 4) for (let i = 0; i < 660; i += 4) { s = (s * 16807) % 2147483647; const k = 0.75 + (s % 1000) / 2000; g.fillStyle = "rgb(" + [200, 150, 125].map((v) => Math.round(Math.min(255, v * k))).join(",") + ")"; g.fillRect(i, j, 4, 4); }
      const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d");
      const draw = () => { const now = performance.now(), dy = 0.8 * Math.sin((2 * Math.PI * now) / 2500), f = 0.6 * Math.sin((2 * Math.PI * now) / 4000); x.drawImage(t, -10, dy - 10); for (const [cx, side] of [[299.6, -1], [340.4, 1]]) { x.save(); x.beginPath(); x.arc(cx, 186.4 + dy, 15, 0, 2 * Math.PI); x.clip(); x.drawImage(t, side * f - 10, dy - 10); x.restore(); } };
      draw(); setInterval(draw, 33); return Promise.resolve(c.captureStream(30)); };
    if (location.search.includes("seg=bad")) window.__SEG_FAKE__ = () => { const w = 256, h = 144, data = new Float32Array(w * h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = ((i + 0.5) * 640) / w, y = ((j + 0.5) * 480) / h; data[j * w + i] = y >= window.__truth(x) - 60 || (Math.abs(x - 320) < 62 && y > 60) ? 0.95 : 0.05; } return { data, w, h }; };   // 肩を 60 画素上に間違える
    if (location.search.includes("pose=fake")) window.__POSE_FAKE__ = () => (window.__noBody ? null : Array.from({ length: 33 }, (_, i) => (i === 11 ? { x: 450 / 640, y: 416 / 480, visibility: 0.95 } : i === 12 ? { x: 190 / 640, y: 330 / 480, visibility: 0.3 } : { x: 0.5, y: 0.3, visibility: i === 0 ? 0.9 : 0 })));
    if (location.search.includes("gum=person")) navigator.mediaDevices.getUserMedia = async () => { const i = new Image(); i.src = "/__person"; await i.decode(); const c = document.createElement("canvas"); c.width = 640; c.height = 480; const x = c.getContext("2d"), w = (480 * i.width) / i.height; const draw = () => { x.fillStyle = "#888"; x.fillRect(0, 0, 640, 480); x.drawImage(i, 320 - w / 2, 0, w, 480); }; draw(); setInterval(draw, 33); return c.captureStream(30); };
    // スマホの内側カメラのまね(縦の 4:3 か 16:9、ズームは 1〜4 で、今は 2)。頼まれた内容を覚える
    if (location.search.includes("gum=phone")) navigator.mediaDevices.getUserMedia = async (c) => { window.__asked = c.video; const k = document.createElement("canvas"); k.width = 720; k.height = c.video.height.ideal === 960 ? 960 : 1280; const x = k.getContext("2d"); const draw = () => { x.fillStyle = "#777"; x.fillRect(0, 0, 720, 1280); }; draw(); setInterval(draw, 33); const s = k.captureStream(30), t = s.getVideoTracks()[0]; let zoom = 2; t.getCapabilities = () => ({ zoom: { min: 1, max: 4 } }); t.getSettings = () => ({ zoom }); t.applyConstraints = async (a) => { zoom = a.advanced[0].zoom; }; return s; };
    if (location.search.includes("gum=deny")) navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error("deny"), { name: "NotAllowedError" }));
  ` });
  const text = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).textContent`);
  const st = () => ev("window.__breath2()");
  const load = async (query = "", show = true) => { await send("Page.navigate", { url: BASE + query }); await sleep(200); await waitFor(`document.readyState === "complete" && !!window.__breath2`, "読み込み").catch((e) => { throw new Error(e.message + (pageErrors.length ? " | 画面のエラー: " + pageErrors.join(" | ") : "")); }); if (show) await ev(`document.getElementById("details").click(); true`); };   // 計算結果は最初は隠れているので、ふだんは「見る」を押して試す

  // ---- どの組でも使う小道具 ----
  const F = { w: 640, h: 480 };
  const setFace = (o) => ev(`window.__face = ${o ? JSON.stringify(makeFace({ frame: F, ...o })) : "null"}; true`);
  const click = (id) => ev(`document.getElementById("${id}").click(); true`);
  const startM = async () => { await click("measure"); await waitFor(`window.__breath2().measuring`, "準備の後の開始", 8000); };

  if (want("枠")) {
  // ---- A. 本物の顔の部品 ----
  await load();
  await waitFor(`document.getElementById("video").videoWidth > 0`, "偽のカメラの映像");
  await waitFor(`/顔の部品の準備ができました/.test(document.getElementById("status").textContent)`, "顔の部品の読み込み", 60000);
  await waitFor(`/カメラが映っています/.test(document.getElementById("status").textContent)`, "カメラの表示");   // 部品の読み込みの直後は、まだ次のコマが処理されていないことがある
  check("A1 本物の顔の部品(MediaPipe)が読み込めて、カメラが映る", /カメラが映っています\(640 × 480\)/.test(await text("#status")), await text("#status"));
  await waitFor(`document.getElementById("guide").textContent.includes("顔が見つかりません")`, "顔なしの案内");
  await sleep(1500);
  const a = await st();
  check("A2 顔の無い映像では、枠も点も出ない", Object.keys(a.regions).length === 0 && /首の枠: —/.test(await text("#counts")), JSON.stringify(a).slice(0, 200));

  // ---- B. 作り物の顔 ----
  await load("?fake=1");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備");
  const ready = `(() => { const r = window.__breath2().regions; return r.neck?.points?.length > 5 && r.notch?.points?.length > 5; })()`;
  await setFace({ cx: 320, top: 50, h: 160, w: 120 });
  await waitFor(ready, "2つの枠の点");
  await sleep(500);
  const b = (await st()).regions;
  const mid = (a) => ({ x: a.x + a.w / 2, y: a.y + a.h / 2 });
  check("B1 首の枠が、あごのすぐ下に出る(幅 68.4、高さ 27.2、中心はあごから 11.2)", Math.abs(b.neck.area.w - 68.4) < 1 && Math.abs(b.neck.area.h - 27.2) < 1 && Math.abs(mid(b.neck.area).x - 320) < 1 && Math.abs(mid(b.neck.area).y - 221.2) < 1, JSON.stringify(b.neck.area));
  check("B2 胸骨上窩の枠が、その下に出る(幅 30、高さ 28.8、中心はあごから 37.6)", Math.abs(b.notch.area.w - 30) < 1 && Math.abs(b.notch.area.h - 28.8) < 1 && Math.abs(mid(b.notch.area).y - 247.6) < 1, JSON.stringify(b.notch.area));
  const inside = (r) => r.points.every((p) => p.x >= r.box.x - 1 && p.x <= r.box.x + r.box.w + 1 && p.y >= r.box.y - 1 && p.y <= r.box.y + r.box.h + 1);
  check("B3 特徴点は、それぞれの枠の中に出る", inside(b.neck) && inside(b.notch), JSON.stringify([b.neck.points.length, b.notch.points.length]));
  const spread = (r) => { const xs = r.points.map((p) => p.x), ys = r.points.map((p) => p.y); return [(Math.max(...xs) - Math.min(...xs)) / r.box.w, (Math.max(...ys) - Math.min(...ys)) / r.box.h]; };
  check("B4 小さい枠でも、ふちの近くまで、点が散らばる(幅と高さの 6割以上)", spread(b.notch).every((v) => v >= 0.6), JSON.stringify(spread(b.notch)));
  const counts = await text("#counts");
  check("B5 枠ごとの点の数と、案内の文が出る", counts.includes("首の枠: " + b.neck.counts.total + " 個") && counts.includes("胸骨上窩の枠: " + b.notch.counts.total + " 個") && /2つの枠を表示しています|固定しました/.test(await text("#guide")), counts + " / " + (await text("#guide")));
  check("B6 動かない模様では、点を見失わない", b.neck.counts.lost <= 2 && b.notch.counts.lost <= 2, JSON.stringify([b.neck.counts, b.notch.counts]));
  const drawn = await ev(`(() => { const d = document.getElementById("overlay").getContext("2d"), r = window.__breath2().regions; const all = [...r.neck.points, ...r.notch.points]; return all.filter((p) => d.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data[3] > 150).length / all.length; })()`);
  check("B7 点が、画面に描かれている", drawn > 0.9, String(drawn));

  const slide = (v) => ev(`(() => { const s = document.getElementById("slider"); s.value = ${v}; s.dispatchEvent(new Event("input")); return window.__breath2(); })()`);
  const total = (s) => s.regions.neck.counts.total + s.regions.notch.counts.total;
  const hi = await slide(0), lo = await slide(100);
  check("B8 つまみを右にすると、弱い模様の点が増える。下限の数字も出る", total(lo) > total(hi) && Math.abs(lo.minScore - 0.1) < 1e-6 && /下限: 0\.10/.test(await text("#threshold")), JSON.stringify([total(hi), total(lo)]));
  await slide(54);
  await sleep(3500);
  check("B9 3秒ごとの選び直しの後も、点が出続ける", await ev(ready));

  const toggle = (v) => ev(`(() => { const c = document.getElementById("wide"); c.checked = ${v}; c.dispatchEvent(new Event("change")); return window.__breath2(); })()`);
  const w = await toggle(true);
  check("B11 「首のあたり全体」に切り替えると、S1 の広い範囲(幅 132、高さ 176)と点が出る", w.wide && !w.regions.neck && Math.abs(w.regions.wide.area.w - 132) < 1 && Math.abs(w.regions.wide.area.h - 176) < 1 && w.regions.wide.points.length > 20 && /首のあたり全体: \d+ 個/.test(await text("#counts")), JSON.stringify(Object.keys(w.regions)));
  await toggle(false);
  await waitFor(`(() => { const r = window.__breath2().regions; return !r.wide && r.neck?.points.length > 5 && r.notch?.points.length > 5; })()`, "2つの枠に戻る", 8000).catch(() => {});
  const back = await st();
  check("B12 元に戻すと、2つの枠になる", !back.regions.wide && back.regions.neck?.points.length > 5 && back.regions.notch?.points.length > 5, JSON.stringify(Object.keys(back.regions)));
  await setFace({ cx: 450, top: 40, h: 160, w: 120 });
  await waitFor(`(() => { const r = window.__breath2().regions; return r.notch && ["neck", "notch"].every((k) => Math.abs(r[k].area.x + r[k].area.w / 2 - 450) < 2 && r[k].box && Math.abs(r[k].box.x - r[k].area.x) < 6); })()`, "追従");
  check("B10 顔を動かすと、2つの枠と点が追従する。「止める」のボタンはない", await ev(`!document.getElementById("pause")`));

  // ---- 枠の固定 ----
  await setFace(null);
  await waitFor(`Object.keys(window.__breath2().regions).length === 0 && !window.__breath2().locked`, "固定の解除");
  const t0 = Date.now();
  await setFace({ cx: 320, top: 50, h: 160, w: 120 });
  await waitFor(`window.__breath2().regions.neck`, "枠が出る");
  check("L1 枠が出た直後は、固定していない", !(await st()).locked);
  await waitFor(`window.__breath2().locked`, "固定", 5000);
  const took = Date.now() - t0;
  check("L2 動かないでいると、約0.5秒で固定して、案内が出る", took >= 450 && took < 1800 && /固定しました/.test(await text("#guide")), took + " ms");
  await sleep(300);
  const k1 = (await st()).regions;
  await setFace({ cx: 330, top: 54, h: 160, w: 120 });
  await sleep(3600);
  const k2 = await st();
  check("L3 固定中は、少し動いても、枠は固定した位置のまま", k2.locked && JSON.stringify(k2.regions.neck.area) === JSON.stringify(k1.neck.area) && JSON.stringify(k2.regions.notch.area) === JSON.stringify(k1.notch.area), JSON.stringify([k1.neck.area, k2.regions.neck?.area]));
  check("L4 固定中は、点を選び直さない(3秒をこえても)", k2.regions.neck.selectedAt === k1.neck.selectedAt && k2.regions.notch.selectedAt === k1.notch.selectedAt && k2.regions.neck.points.length > 5);
  const sl = await slide(100);
  check("L6 固定中につまみを動かすと、固定した枠の中で選び直す", sl.locked && JSON.stringify(sl.regions.neck.area) === JSON.stringify(k1.neck.area) && sl.regions.neck.selectedAt > k1.neck.selectedAt);
  await slide(54);
  await setFace({ cx: 420, top: 50, h: 160, w: 120 });
  await waitFor(`!window.__breath2().locked`, "大きく動いて解除", 3000);
  check("L7 大きく動くと、固定が解除される", true);
  await waitFor(`window.__breath2().locked && Math.abs(window.__breath2().regions.neck.area.x + window.__breath2().regions.neck.area.w / 2 - 420) < 3`, "新しい場所で固定", 5000);
  check("L8 新しい場所で、また固定する", true);
  const lw = await toggle(true);
  await sleep(1500);
  check("L9 「首のあたり全体」の画面では、固定しない", !lw.locked && !(await st()).locked);
  await toggle(false);

  await setFace({ cx: 320, top: 288, h: 160, w: 120 });
  await waitFor(`document.getElementById("guide").textContent.includes("胸骨上窩の枠が画面の外")`, "胸骨上窩が画面の外");
  check("B14 胸骨上窩だけが画面の外の時は、そう案内する", !!(await st()).regions.neck);
  await setFace({ cx: 320, top: 50, h: 100, w: 75 });
  await waitFor(`document.getElementById("guide").textContent.includes("の枠が小さすぎ")`, "小さすぎる");
  check("B15 顔が遠く、枠が小さすぎる時は、「近づいて」と案内する", true);
  await setFace(null);
  await waitFor(`document.getElementById("guide").textContent.includes("顔が見つかりません") && Object.keys(window.__breath2().regions).length === 0`, "顔が消える");
  check("B16 顔が無くなると、(固定は解除され)枠と点が消える", !(await st()).locked);

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });
  await sleep(500);
  check("B17 幅 390 でも、横にはみ出さない", (await ev(`document.documentElement.scrollWidth`)) <= 390, String(await ev(`document.documentElement.scrollWidth`)));

  // ---- 襟の線 ----
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await load("?gum=collar&fake=1");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(襟)");
  await setFace({ cx: 320, top: 50, h: 160, w: 120 });
  await waitFor(`window.__breath2().collar?.length > 100`, "襟の線", 8000);
  await sleep(600);
  const col = (await st()).collar;
  const off = Math.max(...col.slice(4, -4).map((p) => Math.abs(p.y - (270 - Math.abs(p.x - 320) * 0.3))));
  check("E1 本物の画面の流れで、V字の襟の線が出る(ずれ 4画素以内。幅は顔の幅)", off <= 4 && col[0].x >= 259 && col[0].x < 263 && col[col.length - 1].x > 377 && col[col.length - 1].x <= 381, off.toFixed(1) + " " + col[0].x + " " + col[col.length - 1].x);
  const blue = await ev(`(() => { const d = document.getElementById("overlay").getContext("2d"), c = window.__breath2().collar; return c.filter((p, i) => i % 8 === 4).filter((p) => { const q = d.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data; return q[3] > 100 && q[2] > 150; }).length / c.filter((p, i) => i % 8 === 4).length; })()`);
  check("E2 線が画面に描かれ、「襟の線: 実線」と出る", blue > 0.7 && /襟の線: 実線\(線の上の肌 (9\d|100)% \/ 下の肌 \d%\)/.test(await text("#counts")) && (await st()).collarInfo.mode === "skin" && (await st()).collarInfo.sure, blue + " " + (await text("#counts")));
  await toggle(true); await sleep(500);
  check("E3 「首のあたり全体」の画面では、襟の線は出さない", (await st()).collar === null);
  await toggle(false);
  await waitFor(`window.__breath2().collar?.length > 100`, "襟の線(戻る)", 8000);
  await setFace(null);
  await waitFor(`window.__breath2().collar === null`, "顔が消えると線も消える", 8000);
  check("E4 顔が無くなると、襟の線も消える", true);
  await load("?gum=plain&fake=1");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(境目なし)");
  await setFace({ cx: 320, top: 50, h: 160, w: 120 });
  await waitFor(`window.__breath2().regions.neck`, "枠");
  await sleep(1500);
  check("E5 境目の無い映像でも、参考の線(点線)を出して、理由を表示する", (await st()).collar?.length > 100 && (await st()).collarInfo.sure === false && /参考\(点線[\s\S]*理由: /.test(await text("#counts")), await text("#counts"));

  const open = async (kind) => { await load("?gum=" + kind + "&fake=1"); await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備 " + kind); await setFace({ cx: 320, top: 50, h: 160, w: 120 }); await waitFor(`window.__breath2().regions.neck`, "枠 " + kind); await sleep(1500); };
  await open("beige");
  check("E6 肌に近い色の服では、明るさで線を出し、そのことを表示する", (await st()).collarInfo?.mode === "similar" && /下も肌の色/.test(await text("#counts")), await text("#counts"));
  await open("gray");
  check("E7 上が肌の色でない境目は、点線の参考にする", (await st()).collarInfo?.sure === false && /参考\(点線/.test(await text("#counts")) && /上の肌が少ない/.test(await text("#counts")), await text("#counts"));
  // 点線は、実線より、描かれる画素が少ない
  const painted = () => ev(`(() => { const d = document.getElementById("overlay").getContext("2d"), c = window.__breath2().collar; let n = 0; for (const p of c) { const q = d.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data; if (q[3] > 100 && q[2] > 150) n++; } return n / c.length; })()`);
  const dashed = await painted();
  await open("collar");
  const solid = await painted();
  check("E8 条件に合う時は実線、合わない時は点線で描く", solid > 0.85 && dashed < 0.8 && dashed > 0.2, JSON.stringify([solid, dashed]));

  // ---- 枠の肌の割合 ----
  await open("collar");
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`window.__breath2().locked && Math.abs(window.__breath2().regions.neck.area.y - 230.6) < 3`, "枠の移動", 8000);
  await sleep(800);
  const sh = await st(), ct = await text("#counts");
  check("P1 襟の線の上下で、肌の割合が出る(首はほぼ全部が線より上、胸骨上窩は一部だけ)", sh.collarInfo.sure && sh.regions.neck.skin >= 0.85 && sh.regions.notch.skin > 0.2 && sh.regions.notch.skin < 0.6, JSON.stringify([sh.regions.neck.skin, sh.regions.notch.skin]));
  const pct = (v) => Math.round(v * 100) + "%";
  const shown = [await text("#skinNeck"), await text("#skinNotch")];
  check("P2 右の欄に、2つの枠の肌の割合が出る(参考の文字はない。点の数の欄には重ねて出さない)", shown[0] === pct(sh.regions.neck.skin) && shown[1] === pct(sh.regions.notch.skin) && (await text("#skinNeckNote")) === "" && !/肌 \d/.test(ct.split("襟の線")[0]) && (await ev(`(() => { const a = document.getElementById("skin").getBoundingClientRect(), v = document.getElementById("stage").getBoundingClientRect(); return a.left >= v.right && parseFloat(getComputedStyle(document.getElementById("skinNeck")).fontSize) === 24; })()`)), JSON.stringify(shown) + " " + ct);
  await open("gray");
  check("P3 点線(参考)の時は、「参考」と付ける", /^\d+%$/.test(await text("#skinNeck")) && /参考/.test(await text("#skinNeckNote")) && /参考/.test(await text("#skinNotchNote")), (await text("#skinNeck")) + " " + (await text("#skinNeckNote")));
  await toggle(true); await sleep(300);
  check("P4 「首のあたり全体」の画面では、肌の割合の欄を隠す", await ev(`getComputedStyle(document.getElementById("skin")).display === "none"`));
  await toggle(false);
  await setFace(null);
  await waitFor(`document.getElementById("skinNeck").textContent === "—" && document.getElementById("skinNotchNote").textContent === ""`, "顔が無い時は「—」", 8000);
  check("P5 顔が無い時は、「—」になる", true);

  }
  if (want("測定")) {
  // ---- 呼吸の測定(M1) ----
  await load("?gum=breath&fake=1&sec=28&prep=1");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(測定)");
  check("M1 枠が固定される前は、「測定開始」が押せない", await ev(`document.getElementById("measure").disabled`) && /測定開始\(28秒\)/.test(await text("#measure")));
  const merged = () => ev(`(() => { const b = document.getElementById("merged"), r = b.getBoundingClientRect(), t = (i) => document.getElementById(i).textContent; return { first: document.body.firstElementChild === b, rate: t("mergedRate"), unit: t("mergedUnit"), note: t("mergedNote"), cls: b.className, shown: r.height > 0, inView: r.top >= -1 && r.bottom <= window.innerHeight + 1, size: parseFloat(getComputedStyle(document.getElementById("mergedRate")).fontSize) }; })()`);
  const mg0 = await merged();
  check("MG1 「呼吸数」の欄は、画面の一番上にある。測定の前は「—」", (await ev(`document.querySelector("#merged .mergedName").textContent`)) === "呼吸数" && mg0.first && mg0.shown && mg0.inView && mg0.rate === "—" && mg0.unit === "" && (await ev(`getComputedStyle(document.getElementById("mergedSpec")).display === "none"`)), JSON.stringify(mg0));
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`window.__breath2().locked && !document.getElementById("measure").disabled && window.__breath2().collarInfo?.sure`, "固定と襟の線", 10000);
  await sleep(500);
  const before = await st();
  await click("measure"); await sleep(200);
  const preparing = await st();
  check("R1 押すと、まず準備中になる(まだ測らない。「中止」が出て、つまみは使えない)", preparing.preparing && !preparing.measuring && /準備中 あと 1 秒/.test(await text("#guide")) && (await text("#brNeck")) === "準備中" && await ev(`["slider","wide"].every((i) => document.getElementById(i).disabled) && document.getElementById("measure").hidden && !document.getElementById("cancel").hidden`), JSON.stringify([preparing.preparing, await text("#guide")]));
  await click("cancel"); await sleep(1500);
  check("R2 準備中に中止すると、測り始めない", !(await st()).preparing && !(await st()).measuring && /中止しました/.test(await text("#measureNote")) && await ev(`!document.getElementById("slider").disabled && !document.getElementById("measure").hidden`));
  await waitFor(`!document.getElementById("measure").disabled`, "もう一度押せる(準備の後)", 8000);
  // 下までスクロールしてから測り始めると、一番上に戻る(スマホの幅)
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await sleep(300);
  await ev(`scrollTo(0, document.body.scrollHeight); true`);
  await click("measure");
  await sleep(300);
  const pressed = await ev(`scrollY`);
  const down = await ev(`scrollTo(0, document.body.scrollHeight); scrollY`);
  await waitFor(`window.__breath2().measuring`, "準備の後の開始", 8000);
  await sleep(1500);
  const top = await ev(`(() => { const r = document.getElementById("merged").getBoundingClientRect(); return { y: scrollY, shown: r.top >= -1 && r.bottom <= innerHeight }; })()`);
  check("MG10 「測定開始」を押した時と、測り始めた時に、画面の一番上(呼吸数の欄)が出る", pressed < 2 && down > 100 && top.y < 2 && top.shown, JSON.stringify({ pressed, down, ...top }));
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  const during = await st();
  await sleep(1500);
  const live = await ev(`(() => { const c = document.getElementById("liveWave"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let teal = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - 70) < 30 && d[i + 1] > 180) teal++; return { shown: getComputedStyle(c).display !== "none", teal, unit: document.getElementById("mergedUnit").textContent, offset: parseFloat(document.getElementById("ringProgress").style.strokeDashoffset) }; })()`);
  if (process.env.SHOT) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await ev(`window.scrollTo(0, 0)`); await sleep(400);
    fs.writeFileSync(path.join(process.env.SHOT, "measuring_phone.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  check("MG8 測定中は、波形が流れて、円が進み、残り秒が出る", live.shown && live.teal > 200 && /^残り \d+ 秒$/.test(live.unit) && live.offset < 578 && live.offset > 0, JSON.stringify(live));
  check("M2 開始すると、2つの枠の点が選ばれて、測定中になる", during.measuring && during.measure.neck.count >= 5 && during.measure.notch.count >= 5 && during.measure.neck.samples > 20 && /測定中 残り/.test(await text("#guide")), JSON.stringify(during.measure));
  {
    const c1 = (await st()).collarAt; await sleep(1500); const c2 = (await st()).collarAt;
    check("Z1 測定中は、襟の線を、計算し直さない(測定の前に計算した線のまま。測定が終わるまで、時刻が変わらない)", (await st()).measuring && c1 === c2 && c1 > 0, JSON.stringify([c1, c2]));
  }
  const lineY = (x) => 285 - Math.abs(x - 320) * 0.3;
  check("M3 使う点は、襟の線より上で、枠の中だけ", ["neck", "notch"].every((k) => during.regions[k].points.every((p) => p.y < lineY(p.x) + 3 && p.y >= during.regions[k].box.y - 2 && p.y <= during.regions[k].box.y + during.regions[k].box.h + 2)), JSON.stringify(during.regions.notch.points.map((p) => [Math.round(p.x), Math.round(p.y)])));
  check("M4 測定中は、つまみ・全体の切り替えが使えず、「中止」が出る", await ev(`["slider","wide"].every((i) => document.getElementById(i).disabled) && document.getElementById("measure").hidden && !document.getElementById("cancel").hidden`));
  check("MG2 測定中は、一番上の欄に「測定中」", (await merged()).rate === "測定中", JSON.stringify(await merged()));
  await click("cancel"); await sleep(300);
  check("M5 中止すると、結果は出ず、元に戻る", !(await st()).measuring && (await st()).last === null && /中止しました/.test(await text("#measureNote")) && await ev(`!document.getElementById("slider").disabled`));
  await waitFor(`!document.getElementById("measure").disabled`, "もう一度押せる", 8000);
  await startM();
  await waitFor(`!window.__breath2().measuring`, "測定の終わり", 45000);
  const r = await st();
  check("M6 首と胸骨上窩の両方で、15 ± 1 回/分", r.last.neck.ok && r.last.notch.ok && Math.abs(r.last.neck.bpm - 15) <= 1 && Math.abs(r.last.notch.bpm - 15) <= 1, JSON.stringify(r.last));
  check("M7 結果と使った点の数が、右の欄に出る", /^1[456]\.\d\(判定\)$/.test(await text("#brNeck")) && /^1[456]\.\d\(判定\)$/.test(await text("#brNotch")) && /使った点 \d+ 個/.test(await text("#brNotchNote")) && /測定が終わりました/.test(await text("#measureNote")), (await text("#brNeck")) + " " + (await text("#brNotch")));
  const mg = await merged(), sum = r.merge;
  check("MG3 測定の後、一番上に 15 ± 1 回/分が大きく出る(緑の枠。説明の文はない)", Math.abs(Number(mg.rate) - 15) <= 1 && mg.unit === "回/分" && mg.cls === "ok beat" && mg.size >= 44 && mg.note === "" && sum.used >= 4 && mg.inView, JSON.stringify([mg, sum]));
  await click("details"); await sleep(200);
  check("MG4 「計算結果を隠す」でも、まとめの呼吸数は残る", (await merged()).shown && (await merged()).rate === mg.rate);
  const curve = () => ev(`(() => { const c = document.getElementById("mergedSpec"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let teal = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 100) continue; if (Math.abs(d[i] - 70) < 30 && d[i + 1] > 180 && Math.abs(d[i + 2] - 196) < 30) teal++; } const r = c.getBoundingClientRect(); return { hidden: c.hidden, shown: getComputedStyle(c).display !== "none", teal, fits: r.right <= innerWidth + 1, legend: getComputedStyle(document.getElementById("mergedLegend")).display !== "none" }; })()`);
  const cv = await curve();
  const beat = await ev(`(() => { const b = document.getElementById("merged"); return { wave: getComputedStyle(document.getElementById("liveWave")).display, name: getComputedStyle(b.querySelector(".halo")).animationName, sec: parseFloat(getComputedStyle(b.querySelector(".halo")).animationDuration), offset: parseFloat(document.getElementById("ringProgress").style.strokeDashoffset) }; })()`);
  check("MG9 結果が出ると、流れる波形は消えて、円が一周し、回数の速さでふくらむ", beat.wave === "none" && beat.name === "breathe" && Math.abs(beat.sec - 60 / Number(mg.rate)) < 0.05 && beat.offset === 0, JSON.stringify(beat));
  check("MG6 まとめの回数の下に、太い曲線と、帯の説明が出る。計算結果を隠していても出る", !cv.hidden && cv.shown && cv.legend && cv.teal > 300 && cv.fits, JSON.stringify(cv));
  if (process.env.SHOT) for (const [name, width, height, mobile] of [["merged_pc", 1200, 900, false], ["merged_phone", 390, 844, true]]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile }); await ev(`scrollTo(0, 0); true`); await sleep(500);
    fs.writeFileSync(path.join(process.env.SHOT, name + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  }
  await click("details"); await sleep(200);
  const waves = await ev(`["waveNeck","waveNotch"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[i + 2]) > 100) n++; return n; })`);
  check("M8 2つの波形が描かれる", waves.every((n) => n > 500), JSON.stringify(waves));
  const notes = [await text("#waveNeckNote"), await text("#waveNotchNote")];
  check("M8b 波形の欄に、点の数、追えた点、はっきりした本数、動いた時間が出る", notes.every((t) => /使った点 \d+ 個 \/ 8割以上追えた点 \d+ 個 \/ 周期のはっきりした動き \d+ 本.*大きく動いた時間 \d+%/.test(t) && !/参考\(灰色\)/.test(t)), JSON.stringify(notes));
  const scores = await ev(`["waveNeck", "projNeck", "waveNotch", "projNotch"].map((id) => document.getElementById(id + "Score")?.textContent)`);
  check("M16b 首と胸骨上窩の4つの波形の上に、点数と内訳が出る。きれいな 15回/分の点の波形は 80点以上", scores.every((t) => /^点数 (\d+ [/] 100[(]周期|—)/.test(t || "")) && [scores[0], scores[2]].every((t) => Number(t.split(" ")[1]) >= 80), JSON.stringify(scores));
  check("M16c 大きく動いた時間の内訳のグラフは無い", await ev(`!["movedStep", "movedLost", "movedShift", "movedSpans", "movedNote"].some((id) => document.getElementById(id)) && !document.body.textContent.includes("大きく動いた時間の内訳")`));
  const table = {};
  for (const id of ["cNowWave", "cNowProj", "cAvgWave", "cAvgProj"]) table[id] = await text("#" + id);
  check("M18 比較の表の4マスとも、首と上窩が 15 ± 1 回/分", Object.values(table).every((t) => /^首 1[456]\.\d\(判定\)\n?上窩 1[456]\.\d\(判定\)$/.test(t)), JSON.stringify(table));
  const specs = await ev(`["specNeck","specNotch"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let white = 0, yellow = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 220 && d[i + 1] > 220 && d[i + 2] > 220) white++; if (d[i] > 220 && d[i + 1] > 180 && d[i + 2] < 120) yellow++; } return [white, yellow]; })`);
  const extra = {};
  for (const id of ["cSineWave", "cSineProj"]) extra[id] = await text("#" + id);
  check("M22 正弦波フィットの2マスとも、首と上窩が 15 ± 1 回/分(参考)", Object.values(extra).every((t) => /^首 1[456]\.\d\(参考\)\n?上窩 1[456]\.\d\(参考\)$/.test(t)) && /正弦波フィット: 1[456]\.\d\(参考\)。/.test(await text("#waveNeckNote")), JSON.stringify(extra));
  const neckLabels = (await st()).specLabels;
  check("M23 首と胸骨上窩のグラフに、動きと射影の山の数値が出る", ["neck", "notch"].every((k) => neckLabels[k]?.length === 2 && /^点 1[456]\.\d回\/分/.test(neckLabels[k][0]) && /^射影 1[456]\.\d回\/分/.test(neckLabels[k][1])), JSON.stringify(neckLabels));
  check("M19 スペクトルのグラフに、白(動き)と黄色(射影)の線が描かれる", specs.every(([w, y]) => w > 100 && y > 100), JSON.stringify(specs));
  const cards = [await text("#brNeckProj"), await text("#brNotchProj"), await text("#brBridge"), await text("#brBridgeProj")];
  check("M25 カードに、首と胸骨上窩の射影、鼻すじの動きと射影の 15 ± 1 回/分が出る", cards.every((t) => /^1[456]\.\d\((判定|参考)\)$/.test(t)), JSON.stringify(cards));
  const proj = [await text("#projNeckNote"), await text("#projNotchNote")];
  const projWaves = await ev(`["projNeck","projNotch"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[i + 2]) > 100) n++; return n; })`);
  check("M24 縦の射影でも、首と胸骨上窩の両方で 15 ± 1 回/分。欄の文と波形が出る", r.last.neck.proj.ok && r.last.notch.proj.ok && Math.abs(r.last.neck.proj.bpm - 15) <= 1 && Math.abs(r.last.notch.proj.bpm - 15) <= 1 && proj.every((t) => /^今の判定: 1[456]\.\d\(判定\)。.*対象の帯 \d+ 本/.test(t)) && projWaves.every((n) => n > 500), JSON.stringify([r.last.neck.proj, r.last.notch.proj, proj, projWaves]));
  check("M9 測定の間、枠は固定した位置のまま", JSON.stringify(r.regions.neck.area) === JSON.stringify(before.regions.neck.area), JSON.stringify([before.regions.neck.area, r.regions.neck.area]));
  await waitFor(`!document.getElementById("measure").disabled`, "次の測定の準備", 8000);
  await startM(); await sleep(4000);
  await setFace(null); await sleep(12000);
  check("M10 途中で顔が見えなくなっても、枠は固定したまま、測定は続く", (await st()).measuring && (await st()).locked && /顔が見えません/.test(await text("#guide")));
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`!window.__breath2().measuring`, "測定の終わり(2)", 30000);
  const r2 = await st();
  check("M11 動いた・見えない時間が多いと、判定にせず「参考」(または測れません)と理由", !r2.last.neck.ok && !r2.last.notch.ok && r2.last.neck.reason === "moved" && /^([\d.]+\(参考\)|測れません)$/.test(await text("#brNeck")) && /大きく動いた/.test(await text("#brNeckNote")), JSON.stringify(r2.last));

  const mg2 = await merged();
  check("MG5 顔が長く見えない測定では、まとめは「(参考)」か「測れません」(緑にしない)", mg2.cls !== "ok" && (mg2.unit === "回/分(参考)" || mg2.rate === "測れません"), JSON.stringify([mg2, r2.merge]));

  const notes2 = [await text("#waveNeckNote"), await text("#waveNotchNote")];
  check("M12 動いた時も、波形の欄に状況が出る", notes2.every((t) => /大きく動いた時間 \d+%/.test(t)), JSON.stringify(notes2));

  check("M12b 大きく動いた時間の内訳の文は出ない", notes2.every((t) => !t.includes("内訳") && !t.includes("コマの割合")), JSON.stringify(notes2));
  await waitFor(`!document.getElementById("measure").disabled`, "次の測定の準備(3)", 10000);
  await startM(); await sleep(300);
  await setFace({ cx: 380, top: 73, h: 160, w: 120 });
  await waitFor(`!window.__breath2().measuring`, "測定の終わり(3)", 45000);
  const notes3 = [await text("#waveNeckNote"), await text("#waveNotchNote")];
  check("M14 ずっと顔がずれていると、除かずに計算した参考の波と、その説明が出る", notes3.every((t) => /参考\(灰色\): ほとんどの区間/.test(t) && /大きく動いた時間 (9\d|100)%/.test(t)) && /^([\d.]+\(参考\)|測れません)$/.test(await text("#brNeck")), JSON.stringify([notes3, await text("#brNeck")]));
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });

  // ---- 準備の秒数(指定しない時) ----
  await load("?gum=breath&fake=1&sec=10");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(5秒の確認)");
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`!document.getElementById("measure").disabled`, "固定(5秒の確認)", 10000);
  const tClick = Date.now();
  await click("measure"); await sleep(300);
  const first = await text("#guide");
  await waitFor(`window.__breath2().measuring`, "開始(3秒の後)", 9000);
  const waited = (Date.now() - tClick) / 1000;
  check("R3 指定しなければ、準備は約3秒", /準備中 あと 3 秒/.test(first) && waited > 2.5 && waited < 5, first + " / " + waited.toFixed(1) + " 秒");
  await click("cancel"); await sleep(300);
  await waitFor(`!document.getElementById("measure").disabled`, "固定(固定なしの確認)", 8000);
  await click("measure"); await sleep(1000);
  await setFace(null);   // 準備の途中で顔が見えなくなる(約1秒で、固定が解除される)
  await waitFor(`!window.__breath2().preparing`, "準備の終わり", 8000); await sleep(300);
  check("R4 準備の終わりに枠が固定されていなければ、開始しないで理由を出す", !(await st()).measuring && !(await st()).preparing && /固定されていなかった/.test(await text("#measureNote")), await text("#measureNote"));

  // ---- 40回より速い動き ----
  await load("?gum=breath&fake=1&prep=1&sec=15&bpm=50");
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(速い呼吸)");
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`window.__breath2().locked && !document.getElementById("measure").disabled && window.__breath2().collarInfo?.sure`, "固定と襟の線(速い呼吸)", 10000);
  await startM(); await waitFor(`!window.__breath2().measuring`, "終わり(速い呼吸)", 60000); await sleep(300);
  const quick = [await text("#mergedRate"), await text("#mergedUnit"), await text("#mergedNote"), await text("#brNeck"), await text("#brNeckProj"), await text("#mergedBand")];
  check("MG7 50回/分の動きは、一番上もカードも「40回以上」で、6回などの数は出さない", quick[0] === "40" && /^回\/分以上/.test(quick[1]) && quick[2] === "" && quick[3] === "40回以上" && quick[4] === "40回以上" && /速い範囲/.test(quick[5]), JSON.stringify(quick));
  if (process.env.SHOT) {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await ev(`scrollTo(0, 0); true`); await sleep(500);
    fs.writeFileSync(path.join(process.env.SHOT, "fast_phone.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  }

  // 「計算結果」を隠している間は、途中の波形を計算しない。開くと、出る
  await load("?gum=breath&fake=1&sec=20&prep=1", false);
  await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(途中の波形)");
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`window.__breath2().locked && !document.getElementById("measure").disabled && window.__breath2().collarInfo?.sure`, "固定と襟の線(途中の波形)", 15000);
  const liveNow = () => ev(`["waveNeck","waveNotch"].map((id) => document.getElementById(id).toDataURL() + document.getElementById(id + "Note").textContent).join("|")`);
  await startM(); await sleep(500);
  const atStart = await liveNow(); await sleep(9000);
  const whileHidden = await liveNow();
  await click("details"); await sleep(3500);
  const whileShown = await liveNow();
  check("MG11 「計算結果」を隠している間は、途中の波形を描かない。開くと描く", whileHidden === atStart && whileShown !== whileHidden && (await st()).measuring, JSON.stringify({ same: whileHidden === atStart, changed: whileShown !== whileHidden }));
  await click("cancel"); await sleep(300);
  }
  if (want("肩")) {
  // ---- 肩の線 ----
  {
  await load("?gum=shoulder&fake=1&seg=fake&prep=1&sec=10");
  await waitFor(`window.__breath2().model && window.__breath2().segReady && document.getElementById("video").videoWidth > 0`, "準備(肩)");
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`window.__breath2().shoulders?.left?.points && window.__breath2().shoulders?.right?.points`, "肩の線", 10000);
  await sleep(600);
  const found = (await st()).shoulders, truth = (x) => 300 + Math.max(0, Math.abs(x - 320) - 60) * 0.35;
  const off = ["right", "left"].map((k) => Math.max(...found[k].points.map((p) => Math.abs(p.y - truth(p.x)))));
  check("H1 左右の肩の線が出る(境目とのずれ 4 画素以内、実線)", off.every((v) => v <= 4) && found.right.sure && found.left.sure && found.right.points.every((p) => p.x < 320) && found.left.points.every((p) => p.x > 320), JSON.stringify([off, found.right.why, found.left.why]));
  const lime = await ev(`(() => { const c = document.getElementById("overlay"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - 178) < 30 && d[i + 1] > 225 && Math.abs(d[i + 2] - 89) < 30) n++; return n; })()`);
  check("H2 線が画面に描かれ、「肩の線: 右 実線 / 左 実線」と出る", lime > 300 && /肩の線: 右 実線 \/ 左 実線/.test(await text("#counts")), lime + " " + (await text("#counts")));
  await waitFor(`!document.getElementById("measure").disabled`, "固定(肩)", 8000);
  await click("measure"); await waitFor(`window.__breath2().measuring`, "測定(肩)", 8000);
  const at1 = (await st()).shoulderAt; await sleep(1500);
  check("H3 測定中は、肩の線を調べない", (await st()).shoulderAt === at1 && /測定中は更新しません/.test(await text("#counts")));
  check("H6 測定中も、固定した肩の領域は残る", !!(await st()).bands.right && !!(await st()).bands.left && /肩の領域: 右 固定 \/ 左 固定/.test(await text("#counts")), await text("#counts"));
  await click("cancel"); await sleep(600);
  await waitFor(`window.__breath2().locked && window.__breath2().bands.right && window.__breath2().bands.left`, "固定した領域", 8000);
  const held = (await st()).bands, beforeAt = (await st()).shoulderAt;
  await setFace({ cx: 326, top: 73, h: 160, w: 120 }); await sleep(1500);
  const after = await st();
  check("H7 固定中に少し動いても、肩の領域は固定したまま(線の調べは続く)", after.locked && JSON.stringify(after.bands) === JSON.stringify(held) && after.shoulderAt > beforeAt, JSON.stringify([after.locked, after.shoulderAt - beforeAt]));
  const xs = (b) => b.line.map((p) => Math.abs(p.x - 320) / 120);
  check("H8 肩の領域は、首の外側の決めた範囲で、線の上下の帯(高さの半分 = 顔の高さの 0.12 倍)", ["right", "left"].every((k) => Math.min(...xs(held[k])) >= 0.8 && Math.max(...xs(held[k])) <= 1.5 && Math.abs(held[k].half - 19.2) < 0.01), JSON.stringify([held.right.half, xs(held.right).slice(0, 3)]));
  await setFace(null); await waitFor(`!window.__breath2().locked`, "固定の解除(肩)", 8000); await sleep(600);
  check("H9 顔が無くなると、肩の領域も消える", (await st()).bands.right === null && (await st()).bands.left === null && /肩の領域: 右 なし \/ 左 なし/.test(await text("#counts")), await text("#counts"));
  check("H4 顔が無くなると、肩の線は消える", (await st()).shoulders === null && /肩の線: —/.test(await text("#counts")));
  await load("?gum=shoulder&fake=1&seg=real");
  await waitFor(`/肩の部品の準備ができました/.test(document.getElementById("status").textContent)`, "本物の肩の部品の読み込み", 60000);
  await setFace({ cx: 320, top: 73, h: 160, w: 120 });
  await waitFor(`!!window.__breath2().shoulders`, "本物の肩の部品の結果", 20000);
  await sleep(1000);
  check("H5 本物の切り分けの部品が読み込めて、動き、結果が表示される", /肩の線: 右 .+ \/ 左 .+/.test(await text("#counts")), await text("#counts"));
  console.log("   (参考: 描いた絵に対する本物の部品の結果) " + (await text("#counts")).split("\n").pop());

  }

  // ---- 姿勢の点 ----
  {
    await load("?gum=shoulder&fake=1&seg=fake&pose=fake&prep=1&sec=10");
    await waitFor(`window.__breath2().poseReady && document.getElementById("video").videoWidth > 0`, "準備(姿勢)");
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().pose?.length === 3 && window.__breath2().bands.left`, "姿勢の点", 10000);
    const pixel = (x, y) => ev(`Array.from(document.getElementById("overlay").getContext("2d").getImageData(${x}, ${y}, 1, 1).data).join()`);
    check("PO1 左肩(見える)は塗った点、右肩(自信が低い)は塗らない点。文にも出る", (await pixel(450, 416)) === "255,64,129,255" && (await pixel(190, 330)) !== "255,64,129,255" && /姿勢の点: 右肩 見え具合 30% \/ 左肩 見え具合 95%/.test(await text("#counts")), (await pixel(450, 416)) + " / " + (await pixel(190, 330)) + " " + (await text("#counts")));
    await waitFor(`!document.getElementById("measure").disabled`, "固定(姿勢)", 8000);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "測定(姿勢)", 8000);
    const at = (await st()).poseAt; await sleep(1200);
    check("PO2 測定中は、姿勢の点を調べない", (await st()).measuring && (await st()).poseAt === at);
    await click("cancel"); await ev(`window.__noBody = true`); await sleep(800);
    check("PO3 体が見つからない時は、点が消えて、そのことが出る", (await st()).pose?.length === 0 && /体が見つかりません/.test(await text("#counts")), await text("#counts"));
    await ev(`window.__noBody = false; document.getElementById("useShRight").click(); document.getElementById("useShLeft").click(); true`); await sleep(800);
    check("PO4 肩を1つも選ばない時は、姿勢の部品を動かさない", (await st()).pose === null && !/姿勢の点/.test(await text("#counts")), await text("#counts"));
    await ev(`document.getElementById("useShRight").click(); document.getElementById("useShLeft").click(); true`);
    await load("?gum=shoulder&fake=1&pose=real");
    await waitFor(`/姿勢の部品の準備ができました|姿勢の部品の準備に失敗/.test(document.getElementById("status").textContent)`, "本物の姿勢の部品", 60000);
    await waitFor(`Array.isArray(window.__breath2().pose)`, "本物の姿勢の部品の結果", 20000);
    check("PO5 本物の姿勢の部品が読み込めて、動く", /姿勢の部品の準備ができました/.test(await text("#status")), await text("#status"));
    await load("?gum=shoulder&fake=1&seg=bad&pose=fake&prep=1&sec=10");
    await waitFor(`window.__breath2().poseReady && document.getElementById("video").videoWidth > 0`, "準備(肩の目安)");
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().locked && window.__breath2().bands.left?.posed`, "肩の目安の帯", 10000); await sleep(600);
    const bad = await st(), far = (side) => Math.max(...bad.shoulders[side].points.map((p) => Math.abs(p.y - (300 + Math.max(0, Math.abs(p.x - 320) - 60) * 0.35))));
    const mids = bad.bands.left.line.map((p) => p.x), ends = [Math.min(...mids), Math.max(...mids)];
    check("PO7 切り分けが肩を 60 画素上に間違えても、肩の点がある左肩は境目に合う(4 画素以内)。帯は肩の点(450)より内側だけ。自信が低い右肩は今までの方法", far("left") <= 4 && ends[1] <= 450 && ends[1] >= 444 && ends[0] >= 406 && ends[0] <= 414 && far("right") > 30 && /肩の探し方: 右 今までの方法 \/ 左 肩の点から\(線 [1-9]\d* 本\)/.test(await text("#counts")), JSON.stringify([far("left"), far("right"), ends]) + (await text("#counts")));
    await load("?gum=shoulder&fake=1&seg=fake&pose=fake&prep=1&sec=10");
    await waitFor(`window.__breath2().poseReady && document.getElementById("video").videoWidth > 0`, "準備(あごが下がった時)");
    await setFace({ cx: 320, top: 195, h: 160, w: 120 });   // あごは 355。左肩の線(約 315〜325)より下
    await waitFor(`window.__breath2().shoulders?.left?.target`, "肩の線(あごが下がった時)", 10000); await sleep(800);
    const low = (await st()).shoulders.left;
    check("PO9 あごが肩の線より下がっても、肩の線に合う(4 画素以内、実線)", low.sure && low.target.top < 300 && Math.max(...low.points.map((p) => Math.abs(p.y - (300 + Math.max(0, Math.abs(p.x - 320) - 60) * 0.35)))) <= 4, JSON.stringify(low));
    await load("?gum=shoulder&move=1&fake=1&seg=fake&pose=fake&prep=1&sec=28");
    await waitFor(`window.__breath2().poseReady && document.getElementById("video").videoWidth > 0`, "準備(内側の帯の測定)");
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().bands.left?.posed && !document.getElementById("measure").disabled`, "固定(内側の帯の測定)", 10000);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(内側の帯の測定)", 8000);
    await waitFor(`!window.__breath2().measuring`, "終わり(内側の帯の測定)", 60000);
    const inner = (await st()).lastShoulders.left;
    check("PO8 肩の点より内側だけの帯でも、肩の上下 15 ± 1 回/分が出る", inner?.ok && Math.abs(inner.bpm - 15) <= 1, JSON.stringify(inner));
    if (process.env.PERSON) {
      await load("?gum=person");
      await waitFor(`window.__breath2().poseReady`, "本物の部品3つ", 90000);
      await waitFor(`window.__breath2().pose?.filter((p) => p.side).length === 2 && window.__breath2().shoulders`, "写真の人の肩の点", 30000); await sleep(1500);
      const s = await st(), sh = Object.fromEntries(s.pose.filter((p) => p.side).map((p) => [p.side, p]));
      check("PO6 人物の写真で、本物の部品が左右の肩の点を出す(本人の右肩は映像の左側)", sh.right.sure && sh.left.sure && sh.right.x < sh.left.x, JSON.stringify(sh));
      console.log("   (参考) " + JSON.stringify(sh) + "\n   " + (await text("#counts")).split("\n").slice(-4).join("\n   ") + "\n   " + JSON.stringify(Object.fromEntries(Object.entries(s.shoulders).map(([k, v]) => [k, { target: v.target, lines: v.lines, why: v.why, line: v.points?.reduce((a, b) => (Math.abs(b.x - v.target?.x) < Math.abs(a.x - v.target?.x) ? b : a)) }]))));
      if (process.env.SHOT) {
        await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 1100, deviceScaleFactor: 1, mobile: false }); await sleep(700);
        fs.writeFileSync(path.join(process.env.SHOT, "pose_person.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
        await send("Emulation.clearDeviceMetricsOverride"); await sleep(300);
      }
    }
  }

  }
  if (want("肩の動き")) {
  // ---- 肩の動きの測定 ----
  {
    await load("?gum=shoulder&move=1&fake=1&seg=fake&prep=1&sec=28");
    await waitFor(`window.__breath2().model && window.__breath2().segReady && document.getElementById("video").videoWidth > 0`, "準備(肩の測定)");
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().locked && window.__breath2().bands.right && window.__breath2().bands.left && !document.getElementById("measure").disabled`, "固定(肩の測定)", 10000);
    await sleep(600);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(肩の測定)", 8000);
    await waitFor(`!window.__breath2().measuring`, "終わり(肩の測定)", 60000);
    const got = (await st()).lastShoulders;
    check("H10 肩の上下(15回/分)を、右と左の両方で 15 ± 1 回/分", ["right", "left"].every((k) => got[k]?.ok && Math.abs(got[k].bpm - 15) <= 1), JSON.stringify(got));
    const cells = [await text("#cNowSh"), await text("#cAvgSh"), await text("#cSineSh")];
    check("H11 比較の表の「肩の線」の列と、波形の欄に出る", /^右 1[456]\.\d\(判定\)\n?左 1[456]\.\d\(判定\)$/.test(cells[0]) && /右 1[456]\.\d/.test(cells[1]) && /右 1[456]\.\d\(参考\)/.test(cells[2]) && /使った列 \d+ 列/.test(await text("#shRightNote")) && /使った列 \d+ 列/.test(await text("#shLeftNote")), JSON.stringify(cells));
    const drawn = await ev(`["shRight","shLeft"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 178) < 30 && d[i + 1] > 225 && Math.abs(d[i + 2] - 89) < 30) n++; return n; })`);
    check("H12 左右の肩の波形が描かれる", drawn.every((n) => n > 300), JSON.stringify(drawn));
    const side = [await text("#brRight"), await text("#brRightProj"), await text("#brLeft"), await text("#brLeftProj"), await text("#cNowShProj")];
    check("H15 左右の肩のカードと表に、肩の線と射影の 15 ± 1 回/分が出る", side.slice(0, 4).every((t) => /^1[456]\.\d\((判定|参考)\)$/.test(t)) && /^右 1[456]\.\d\((判定|参考)\)\n左 1[456]/.test(side[4]), JSON.stringify(side));
    const labels = (await st()).specLabels;
    check("H13 右肩と左肩の周波数のグラフに、山の数値(回/分と Hz)が出る", ["right", "left"].every((k) => labels[k]?.length === 2 && /^射影 1[456]/.test(labels[k][1]) && /^肩 1[456]\.\d回\/分\(0\.2[3-7] Hz\)$/.test(labels[k][0])), JSON.stringify(labels));
    const specs2 = await ev(`["specRight","specLeft"].map((id) => { const c = document.getElementById(id), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 178) < 30 && d[i + 1] > 225 && Math.abs(d[i + 2] - 89) < 30) n++; return n; })`);
    check("H14 右肩と左肩のグラフに、黄緑の線が描かれる", specs2.every((n) => n > 300), JSON.stringify(specs2));
  }

  }
  if (want("鼻")) {
  // ---- 鼻すじの上下の測定(映像は、全体が縦に 24回/分でゆれる) ----
  {
    await load("?gum=nose&fake=1&prep=1&sec=28");
    await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(鼻すじ)");
    await setFace({ cx: 320, top: 50, h: 220, w: 170 });
    const hiddenB = () => ev(`[...document.querySelectorAll(".bridgeopt")].filter((e) => getComputedStyle(e).display === "none").length + "/" + document.querySelectorAll(".bridgeopt").length`);
    const off = await hiddenB();
    await ev(`document.getElementById("useBridge").click(); true`); await sleep(300);
    const hiddenOff = await hiddenB();
    await ev(`document.getElementById("useBridge").click(); true`); await sleep(300);
    const on = await st();
    check("BR1 鼻すじは最初からオンで欄が出ていて、オフにすると隠れる", /^0\//.test(off) && /^([1-9]\d*)\/\1$/.test(hiddenOff) && /^0\//.test(await hiddenB()) && on.useBridge, JSON.stringify([off, hiddenOff]));
    await waitFor(`window.__breath2().locked && !document.getElementById("measure").disabled`, "固定(鼻すじ)", 10000);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(鼻すじ)", 8000); await sleep(13000);
    const mid = await st(), teal = (id) => ev(`(() => { const c = document.getElementById("${id}"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200 && Math.abs(d[i] - 128) < 15 && Math.abs(d[i + 1] - 203) < 15 && Math.abs(d[i + 2] - 196) < 15) n++; return n; })()`);
    check("BR2 測定中に、鼻すじの点だけを追い、点と途中の波形を描く", mid.bridge?.count >= 5 && mid.bridge.samples > 20 && (await teal("overlay")) > 30 && (await teal("waveBridge")) > 200, JSON.stringify([mid.bridge, mid.nose]));
    await waitFor(`!window.__breath2().measuring`, "終わり(鼻すじ)", 60000);
    const got = await st();
    check("BR3 頭の上下(24回/分)を、24 ± 1 回/分。カード、表、グラフに出る", got.lastBridge.ok && Math.abs(got.lastBridge.bpm - 24) <= 1 && got.lastProj.bridge?.ok && /^2[345]\.\d\(/.test(await text("#brBridgeProj")) && /^2[345]\.\d\(判定\)$/.test(await text("#brBridge")) && /鼻先との差/.test(await text("#brBridgeNote")) && /^2[345]\.\d\(判定\)$/.test(await text("#cNowBridge")) && /^鼻すじ 2[345]\.\d回/.test(got.specLabels.bridge?.[0] || "") && (await teal("specBridge")) > 300, JSON.stringify(got.lastBridge) + (await text("#brBridgeNote")));
    if (process.env.SHOT) {
      await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 1500, deviceScaleFactor: 1, mobile: false }); await sleep(500);
      fs.writeFileSync(path.join(process.env.SHOT, "bridge_pc.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
      await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    }
  }

  }
  if (want("画面")) {
  // ---- 測る位置を選ぶ別窓 ----
  {
    const vis = (cls) => ev(`[...document.querySelectorAll(".${cls}")].filter((e) => getComputedStyle(e).display !== "none").length`);
    const set = (want) => ev(`(() => { const u = window.__breath2().use, w = ${JSON.stringify(want)}; for (const k of Object.keys(u)) if (u[k] !== w.includes(k)) document.getElementById("use" + k[0].toUpperCase() + k.slice(1)).click(); return window.__breath2().use; })()`);
    const shot = async (name, width, height, mobile) => { if (!process.env.SHOT) return; await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile }); await sleep(400); fs.writeFileSync(path.join(process.env.SHOT, name + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false }); };
    const ready = `window.__breath2().locked && !document.getElementById("measure").disabled`;
    await load("?gum=nose&fake=1&prep=1&sec=28");
    await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(別窓)");
    await setFace({ cx: 320, top: 50, h: 220, w: 170 });
    await click("openPlaces"); await sleep(200);
    check("PL1 ボタンで別窓が開き、5か所のチェックが出る。最初は、5か所とも(鼻翼はない)", (await ev(`document.getElementById("places").open && document.querySelectorAll("#placeSet input").length`)) === 5 && (await text("#placesNow")) === "測る位置: 首、胸骨上窩、右肩、左肩、鼻すじ〜鼻先", await text("#placesNow"));
    await shot("places_pc", 1200, 900, false); await shot("places_phone", 390, 844, true);
    await set([]); await sleep(400);
    check("PL2 1つも選ばないと、測定できず、案内が出る", /1つ以上選んで/.test(await text("#guide")) && (await ev(`document.getElementById("measure").disabled`)) && !(await st()).locked, await text("#guide"));
    await set(["bridge"]); await click("closePlaces"); await sleep(300);
    check("PL3 選んだ位置の欄だけが残り、別窓が閉じる", !(await ev(`document.getElementById("places").open`)) && (await vis("neckopt")) === 0 && (await vis("notchopt")) === 0 && (await vis("boxopt")) === 0 && (await vis("shrightopt")) === 0 && (await vis("shoulderopt")) === 0 && (await vis("bridgeopt")) > 5, await text("#placesNow"));
    // 顔を近づけて、首の枠が画面の外でも、顔だけなら測れる
    await setFace({ cx: 320, top: 30, h: 435, w: 330 });
    await waitFor(ready, "固定(顔だけ)", 10000);
    check("PL4 顔だけの時は、首が画面の外でも固定できる。首の枠と点は作らない", Object.keys((await st()).regions).length === 0 && /位置を固定しました/.test(await text("#guide")), await text("#guide"));
    await setFace({ cx: 320, top: 50, h: 220, w: 170 }); await sleep(1500); await waitFor(ready, "固定(顔だけ2)", 10000);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(顔だけ)", 8000); await sleep(1500);
    const mid = await st();
    check("PL5 選んだ鼻すじだけを追う(首、胸骨上窩、肩は追わない)", Object.keys(mid.measure).length === 0 && mid.measuringShoulders.length === 0 && mid.bridge.count >= 5 && mid.bridge.samples > 5, JSON.stringify([mid.measure, mid.bridge]));
    await waitFor(`!window.__breath2().measuring`, "終わり(顔だけ)", 60000);
    const got = await st();
    check("PL6 選んだ鼻すじだけの結果が出る", got.lastBridge.ok && Math.abs(got.lastBridge.bpm - 24) <= 1 && got.specLabels.bridge.length === 2 && (await text("#cNowWave")) === "—" && (await text("#cNowSh")) === "—" && /測定が終わりました$/.test(await text("#measureNote")), JSON.stringify([got.lastBridge, got.specLabels.bridge]) + (await text("#measureNote")));
    await load("?gum=nose&fake=1&prep=1&sec=10&keep=1");
    check("PL7 開き直しても、選んだ位置を覚えている", (await text("#placesNow")) === "測る位置: 鼻すじ〜鼻先", await text("#placesNow"));
    await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(首だけ)");
    await setFace({ cx: 320, top: 50, h: 220, w: 170 });
    await set(["neck"]); await waitFor(ready, "固定(首だけ)", 10000);
    await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(首だけ)", 8000); await sleep(1000);
    const neck = await st();
    check("PL8 首だけを選ぶと、首だけを追う", Object.keys(neck.measure).join() === "neck" && neck.bridge === null && neck.measuringShoulders.length === 0 && Object.keys(neck.regions).join() === "neck", JSON.stringify(neck.measure));
    await waitFor(`!window.__breath2().measuring`, "終わり(首だけ)", 40000);
    check("PL9 首だけの結果が出て、表に上窩は出ない", Object.keys((await st()).last).join() === "neck" && /^首 [^上]*$/.test(await text("#cNowWave")), await text("#cNowWave"));
    await click("openPlaces"); await click("resetPlaces"); await sleep(200);
    check("PL10 「最初の設定に戻す」で、元の5か所に戻る", (await text("#placesNow")) === "測る位置: 首、胸骨上窩、右肩、左肩、鼻すじ〜鼻先");
    await click("closePlaces");
  }

  // ---- 映像を、画面の板(canvas #view)に描いて見せる(スマホで、<video> の絵だけが小さく出る不具合の対策) ----
  {
    await load("?fake=1");
    await waitFor(`document.getElementById("video").videoWidth > 0 && window.__viewDraws > 8`, "板に、映像を描く", 20000);
    await sleep(500);
    const vi = await ev(`(() => {
      const v = document.getElementById("video"), c = document.getElementById("view"), o = document.getElementById("overlay"), st = document.getElementById("stage");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      const stat = (x0, x1) => { let n = 0, s = 0, s2 = 0; for (let y = 0; y < c.height; y += 4) for (let x = x0; x < x1; x += 4) { const i = (y * c.width + x) * 4, l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; n++; s += l; s2 += l * l; } const m = s / n; return { mean: Math.round(m), sd: Math.round(Math.sqrt(Math.max(0, s2 / n - m * m))) }; };
      const cr = c.getBoundingClientRect(), or = o.getBoundingClientRect(), vr = v.getBoundingClientRect(), vs = getComputedStyle(v);
      return { left: stat(0, c.width / 2), right: stat(c.width / 2, c.width), cw: c.width, ch: c.height, vw: v.videoWidth, vh: v.videoHeight, cls: st.classList.contains("viewcanvas"), cdisp: getComputedStyle(c).display,
        same: [cr.left, cr.top, cr.width, cr.height].map(Math.round).join() === [or.left, or.top, or.width, or.height].map(Math.round).join(), rect: [cr.width, cr.height].map(Math.round), stageH: Math.round(st.getBoundingClientRect().height),
        vbox: [Math.round(vr.width), Math.round(vr.height)], vop: vs.opacity, vdisp: vs.display, tc: getComputedStyle(c).transform, to: getComputedStyle(o).transform };
    })()`);
    check("V1 映像は、画面の板(#view)に描かれている。左半分は、濃い模様(ばらつきが大きい)、右半分は、ごく薄い模様", vi.left.sd > 15 && vi.right.sd < vi.left.sd / 2 && vi.left.mean > 30, JSON.stringify([vi.left, vi.right]));
    check("V2 板は、映像と同じ大きさ(縦横の画素)で、重ねる絵(オーバーレイ)と同じ位置・同じ大きさ。<video> は、見えない小さな箱(透明、2px)で、display:none ではない。枠の高さは、板の高さと同じ", vi.cw === vi.vw && vi.ch === vi.vh && vi.cls && vi.cdisp === "block" && vi.same && vi.vbox[0] <= 2 && vi.vop === "0" && vi.vdisp !== "none" && vi.stageH === vi.rect[1], JSON.stringify(vi));
    check("V3 鏡の向きは、板と、オーバーレイで、そろっている(左右反転)", vi.tc === vi.to && /^matrix\(-1,/.test(vi.tc), JSON.stringify([vi.tc, vi.to]));
    const t1 = await ev(`({ t: document.getElementById("video").currentTime, n: window.__viewDraws })`);
    await sleep(600);
    const t2 = await ev(`({ t: document.getElementById("video").currentTime, n: window.__viewDraws, paused: document.getElementById("video").paused })`);
    check("V4 見えない <video> が、止まらずに動き続けている(時間が動き〔偽のカメラは、約0.33秒で1周〕、板への描き込みも続く)", t2.t !== t1.t && !t2.paused && t2.n - t1.n >= 5, JSON.stringify([t1, t2]));
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(500);
    const nr = await ev(`(() => { const c = document.getElementById("view").getBoundingClientRect(), o = document.getElementById("overlay").getBoundingClientRect(); return { same: [c.left, c.top, c.width, c.height].map(Math.round).join() === [o.left, o.top, o.width, o.height].map(Math.round).join(), w: Math.round(c.width), h: Math.round(c.height), over: document.documentElement.scrollWidth }; })()`);
    check("V7 狭い画面(390)でも、板は、枠の幅いっぱいで、映像と同じ縦横比(4:3)。オーバーレイと同じ位置・大きさ。横にはみ出さない", nr.same && nr.w > 300 && Math.abs(nr.h - (nr.w * 3) / 4) <= 2 && nr.over <= 390, JSON.stringify(nr));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    await load("?fake=1&view=video");
    await waitFor(`document.getElementById("video").videoWidth > 0`, "今までの見せ方の映像", 15000);
    await sleep(1000);
    const old = await ev(`(() => { const v = document.getElementById("video"), c = document.getElementById("view"), vr = v.getBoundingClientRect(); return { cls: document.getElementById("stage").classList.contains("viewcanvas"), cdisp: getComputedStyle(c).display, vw: Math.round(vr.width), vop: getComputedStyle(v).opacity, draws: window.__viewDraws || 0 }; })()`);
    check("V8 ?view=video では、今までの見せ方(<video> が見える。板は出ない。板には描かない)", !old.cls && old.cdisp === "none" && old.vw > 200 && old.vop === "1" && old.draws === 0, JSON.stringify(old));
  }

  // ---- スマホの幅では、案内の文と「測定開始」を、画面の下に固定する ----
  {
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await load("?fake=1");
    await waitFor(`document.getElementById("video").videoWidth > 0`, "狭い画面の映像", 15000);
    await sleep(500);
    const bar = () => ev(`(() => { const c = document.getElementById("controls"), r = c.getBoundingClientRect(), g = document.getElementById("guide").getBoundingClientRect(), m = document.getElementById("measure").getBoundingClientRect(), vh = window.innerHeight;
      return { pos: getComputedStyle(c).position, bottom: Math.round(r.bottom), vh, h: Math.round(r.height), gIn: g.top >= r.top - 1 && g.bottom <= r.bottom + 1, mIn: m.top >= r.top - 1 && m.bottom <= r.bottom + 1, mw: Math.round(m.width), over: document.documentElement.scrollWidth, sy: Math.round(window.scrollY), page: document.documentElement.scrollHeight }; })()`);
    const b1 = await bar();
    check("W1 スマホの幅(390)では、案内の文と「測定開始」が、画面の下に固定されている(下の端が、画面の下の端。高さ 200px 以内。ボタンは、幅いっぱい)", b1.pos === "fixed" && Math.abs(b1.bottom - b1.vh) <= 1 && b1.h <= 200 && b1.gIn && b1.mIn && b1.mw > 300 && b1.over <= 390, JSON.stringify(b1));
    await ev(`window.scrollTo(0, 600); true`); await sleep(300);
    const b2 = await bar();
    check("W2 下へスクロールしても、同じ場所に見えている(ページの途中でも)", b2.sy > 300 && b2.pos === "fixed" && Math.abs(b2.bottom - b2.vh) <= 1 && b2.mIn, JSON.stringify(b2));
    await ev(`window.scrollTo(0, document.documentElement.scrollHeight); true`); await sleep(300);
    const last = await ev(`(() => { const els = [...document.querySelectorAll("main *")].filter((e) => e.getClientRects().length && !e.closest("#controls")); const bottom = Math.max(...els.map((e) => e.getBoundingClientRect().bottom)); return { bottom: Math.round(bottom), top: Math.round(document.getElementById("controls").getBoundingClientRect().top) }; })()`);
    check("W3 ページの末尾までスクロールすると、最後の内容が、固定した部分に隠れない", last.bottom <= last.top + 1, JSON.stringify(last));
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    await load("?fake=1");
    await sleep(300);
    const wd = await ev(`getComputedStyle(document.getElementById("controls")).position`);
    check("W4 広い画面(1200)では、固定しない(今までどおり、右の欄に並ぶ)", wd === "static", wd);
  }

  // ---- 題名、絵(manifest)、計算結果のオン・オフ、頭の位置の目安 ----
  {
    await load("?fake=1");
    await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(題名・絵)");
    check("T1 題名は「呼吸数の測定」(タブの題名と、画面の見出し)。「試作」は付かない", (await ev(`document.title`)) === "呼吸数の測定" && (await text("h1")) === "呼吸数の測定", await ev(`document.title`));
    const man = await ev(`fetch("manifest.webmanifest").then((r) => r.json()).then((m) => ({ ok: true, m }))`);
    check("T2 manifest.webmanifest が読め、名前が「呼吸数の測定」、全画面(standalone)、絵は 192 と 512", man.m.name === "呼吸数の測定" && man.m.short_name === "呼吸数の測定" && man.m.display === "standalone" && man.m.icons.some((i) => i.sizes === "192x192") && man.m.icons.some((i) => i.sizes === "512x512") && man.m.start_url === "./", JSON.stringify(man.m));
    const icons = await ev(`Promise.all(["icon-192.png", "icon-512.png", "icon-180.png"].map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r([u, i.naturalWidth, i.naturalHeight]); i.onerror = () => r([u, 0, 0]); i.src = u; })))`);
    const links = await ev(`({ manifest: !!document.querySelector('link[rel="manifest"]'), touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href"), icon: document.querySelector('link[rel="icon"]')?.getAttribute("href"), theme: !!document.querySelector('meta[name="theme-color"]') })`);
    check("T3 絵(192・512・iPhone 用の 180)が、その大きさで読め、<head> に、manifest・apple-touch-icon・icon・theme-color の指定がある", JSON.stringify(icons) === JSON.stringify([["icon-192.png", 192, 192], ["icon-512.png", 512, 512], ["icon-180.png", 180, 180]]) && links.manifest && links.touch === "icon-180.png" && links.icon === "icon-192.png" && links.theme, JSON.stringify([icons, links]));
  }
  {
    const alpha = () => ev(`(() => { const c = document.getElementById("overlay"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n; })()`);
    const shown = (sel) => ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).display !== "none"`);
    await load("?fake=1", false);
    await waitFor(`window.__breath2().model && document.getElementById("video").videoWidth > 0`, "準備(目安)");
    check("S0 開いた直後は、計算結果を隠している。ボタンは「計算結果を見る」。位置ごとの結果も隠している", (await st()).hideDetails && !(await shown("#waves")) && !(await shown("#compare")) && !(await shown("#breath")) && (await text("#cardsButton")) === "位置ごとの結果を見る" && (await text("#details")) === "計算結果を見る" && (await ev(`document.getElementById("details").getAttribute("aria-pressed")`)) === "true");
    await click("cardsButton"); await sleep(100);
    const opened = (await shown("#breath")) && (await text("#cardsButton")) === "位置ごとの結果を隠す" && (await ev(`document.getElementById("cardsButton").getAttribute("aria-pressed")`)) === "true";
    await click("cardsButton"); await sleep(100);
    check("S8 ボタンで、位置ごとの結果を出したり隠したりできる", opened && !(await shown("#breath")) && (await text("#cardsButton")) === "位置ごとの結果を見る");
    await click("cardsButton");   // この後の確認は、出した状態で行う
    await click("details");
    await sleep(500);
    const noFace = await alpha();
    check("D1 顔が無く、枠が固定されていない時は、頭の位置の目安(点線のだ円と文字)が、映像の上に出る", noFace > 300, String(noFace));
    const top = await ev(`(() => { const c = document.getElementById("overlay"), d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; const g = { cx: c.width / 2, top: c.height * 0.5 - c.height * 0.33 }; let n = 0; for (let y = Math.round(g.top) - 4; y <= Math.round(g.top) + 4; y++) for (let x = Math.round(g.cx) - 60; x <= Math.round(g.cx) + 60; x++) if (d[(y * c.width + x) * 4 + 3] > 0) n++; return n; })()`);
    check("D2 だ円の上の端(画面の高さの 17% の所)の近くに、線が描かれている", top > 20, String(top));
    await ev(`document.getElementById("details").click(); true`);
    await sleep(200);
    check("D3 「計算結果を隠す」にしても、頭の位置の目安は、出ている(計算結果ではないため)", (await alpha()) > 300);
    await ev(`document.getElementById("details").click(); true`);
    await setFace({ cx: 320, top: 200, h: 160, w: 120 });
    await waitFor(`/カメラを少し下へ/.test(document.getElementById("guide").textContent)`, "顔が下すぎる時の案内", 8000);
    check("D4 顔が画面の下に寄っていると、案内の文に、カメラを下へ向ける文が足される(今までの文も残る)", /下に寄っています/.test(await text("#guide")) && /\n/.test(await text("#guide")), await text("#guide"));
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().locked`, "固定(目安)", 10000);
    await sleep(300);
    check("D5 目安に合う顔で、枠が固定されると、案内に目安の文はない", !/点線|カメラを少し下へ|はなれて|近づいて/.test(await text("#guide")), await text("#guide"));
    // 計算結果のオン・オフ(枠が固定された状態で)
    const hidden = ["#waves", "#compare", "#skin", ".tips"], always = ["#measure", "#guide", "#breath", "#details", "#stage"];
    const on = await alpha();
    check("S1 「見る」を押すと、計算結果が見える(枠・点・線が描かれ、波形・比較の表・点の数・肌の割合・つまみ・注意書きが出る)。ボタンは「計算結果を隠す」", on > 1000 && (await Promise.all(hidden.map(shown))).every(Boolean) && (await shown(".panel.detail")) && (await text("#details")) === "計算結果を隠す" && (await ev(`document.getElementById("details").getAttribute("aria-pressed")`)) === "false", String(on));
    await ev(`document.getElementById("details").click(); true`);
    await sleep(300);
    const off = await alpha();
    check("S2 押すと、映像の上の枠・点・線・顔の点が消える(固定中は、頭の位置の目安もない)。ボタンは「計算結果を見る」", off === 0 && (await text("#details")) === "計算結果を見る" && (await ev(`document.getElementById("details").getAttribute("aria-pressed")`)) === "true" && (await st()).hideDetails, String(off));
    check("S3 波形、比較の表、スペクトル、肌の割合、点の数と凡例、つまみ、注意書きが、まとめて隠れる", (await Promise.all(hidden.map(shown))).every((v) => !v) && (await ev(`[...document.querySelectorAll(".panel")].every((p) => getComputedStyle(p).display === "none")`)));
    check("S4 映像、案内の文、「測定開始」、呼吸数のカードは、隠れない。測定開始は、押せる状態のまま(固定中)", (await Promise.all(always.map(shown))).every(Boolean) && !(await ev(`document.getElementById("measure").disabled`)), JSON.stringify(await Promise.all(always.map(shown))));
    await sleep(600);
    check("S5 隠している間も、枠の固定と点の追跡は続く(状態が変わらない)", (await st()).locked && (await st()).regions.neck.points.length > 5);
    await ev(`document.getElementById("details").click(); true`);
    await sleep(300);
    check("S6 もう一度押すと、元に戻る(枠・点・線と、波形などが、また出る)", (await alpha()) > 1000 && (await Promise.all(hidden.map(shown))).every(Boolean) && (await text("#details")) === "計算結果を隠す");
    await ev(`document.getElementById("details").click(); true`);
    await startM();
    await sleep(800);
    check("S7 計算結果を隠したまま、測定ができる(測定中。案内の文が出る)", (await st()).measuring && /測定中 残り/.test(await text("#guide")) && (await alpha()) === 0, await text("#guide"));
    await click("cancel"); await sleep(500);
  }

  }
  if (want("手ぶれ")) {
  // ---- 手ぶれの補正(肩だけ) ----
  {
    const measureShake = async (gum, on, sec) => {
      await load("?gum=" + gum + "&fake=1&seg=fake&prep=1&sec=" + sec);
      await waitFor(`window.__breath2().model && window.__breath2().segReady && document.getElementById("video").videoWidth > 0`, "準備(手ぶれ)");
      const first = await ev(`({ on: window.__breath2().steady, col: getComputedStyle(document.getElementById("cNowSteady")).display })`);
      if (on) await ev(`document.getElementById("useSteady").click(); true`);
      await setFace({ cx: 320, top: 73, h: 160, w: 120 });
      await waitFor(`window.__breath2().locked && window.__breath2().bands.right && window.__breath2().bands.left && !document.getElementById("measure").disabled`, "固定(手ぶれ)", 15000);
      await sleep(600); await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(手ぶれ)", 8000);
      await sleep(2000);
      return { first, during: await st() };
    };
    const a = await measureShake("shake", true, 30);
    check("SH1 PC では、最初はオフ(列も出ない)。オンにすると、背景の点を追う", !a.first.on && a.first.col === "none" && a.during.shaking?.usable && a.during.shaking.count >= 8 && a.during.shaking.frames > 5, JSON.stringify([a.first, a.during.shaking]));
    if (process.env.SHOT) fs.writeFileSync(path.join(process.env.SHOT, "shake_measuring.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await waitFor(`!window.__breath2().measuring`, "終わり(手ぶれ)", 60000); await sleep(300);
    const s = await st(), near = (v, b) => v != null && Math.abs(v - b) <= 1;
    console.log("   (参考) 補正なし " + JSON.stringify(s.lastShoulders) + " あり " + JSON.stringify(s.lastSteady) + " " + JSON.stringify(s.lastShake));
    check("SH2 手ぶれ(23回/分)の中の呼吸(15回/分)を、補正ありの左右が 15 ± 1 で出す。補正なしは 23 になる", ["right", "left"].every((k) => near(s.lastSteady[k]?.rough, 15) && near(s.lastShoulders[k]?.rough, 23)), JSON.stringify([s.lastSteady, s.lastShoulders]));
    const cell = await text("#cNowSteady"), note = await text("#shakeNote");
    check("SH3 比較の表に、補正なしと並べて「(参考)」で出す。揺れの幅も出す", /^右 1[456]\.\d\(参考\)\n左 1[456]\.\d\(参考\)$/.test(cell) && /^右 2[234]/.test(await text("#cNowSh")) && /揺れの幅 上下 [56]\.\d/.test(note) && (await ev(`getComputedStyle(document.getElementById("cNowSteady")).display`)) !== "none", JSON.stringify([cell, note]));
    check("SH4 周波数のグラフに、補正なし、補正あり、射影の3本が出る", ["right", "left"].every((k) => s.specLabels[k].length === 3 && /^補正 1[456]/.test(s.specLabels[k][1]) && /^射影 /.test(s.specLabels[k][2])), JSON.stringify(s.specLabels));
    if (process.env.SHOT) {
      await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await ev(`document.getElementById("compare").scrollIntoView(); true`); await sleep(400);
      fs.writeFileSync(path.join(process.env.SHOT, "shake_phone.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
      await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
    }
    // すべての方法の補正
    await measureShake("steady", true, 30);
    await waitFor(`!window.__breath2().measuring`, "終わり(手ぶれ、すべて)", 90000); await sleep(300);
    const w = await st();
    console.log("   (参考) 枠: 補正なし " + JSON.stringify(w.lastRaw) + " あり " + JSON.stringify(w.lastFix) + " " + JSON.stringify(w.lastShake));
    const methods = ["result", "proj"], fixedOk = ["neck", "notch"].flatMap((k) => methods.map((m) => near(w.lastFix?.[k]?.[m], 15)));
    check("SH8 首と胸骨上窩の動きと射影で、補正すると 15 ± 1 回/分(4つのうち3つ以上)。点の動きの補正なしは、手ぶれの速さ(23 か 32)になる", fixedOk.filter(Boolean).length >= 3 && ["neck", "notch"].every((k) => near(w.lastRaw[k].result, 23) || near(w.lastRaw[k].result, 32.2)), JSON.stringify([w.lastRaw, w.lastFix]));
    const scores = await ev(`["waveNeck", "projNeck", "waveNotch", "projNotch"].map((id) => document.getElementById(id + "Score").textContent)`);
    check("SH9 波形の上に、補正なしと補正ありの点数を並べ、表の2行目に補正の回数を出す", scores.every((t) => /^補正なし: 点数 .*\n手ぶれ補正[(]白い線[)]: .*[(]参考[)] 点数 |^補正なし: 点数 .*\n手ぶれ補正[(]白い線[)]: 測れません/s.test(t)) && /^首 .*\n首補正 .*\n上窩 .*\n上窩補正 /.test(await text("#cNowWave")), JSON.stringify([scores, await text("#cNowWave")]));
    if (process.env.SHOT) { await ev(`document.getElementById("waveNeck").scrollIntoView(); window.scrollBy(0, -90); true`); await sleep(400); fs.writeFileSync(path.join(process.env.SHOT, "steady_waves.png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")); }
    // 鼻すじと鼻翼も
    await load("?gum=steady&fake=1&seg=fake&prep=1&sec=30");
    await waitFor(`window.__breath2().model && window.__breath2().segReady && document.getElementById("video").videoWidth > 0`, "準備(手ぶれ、鼻)");
    await ev(`for (const id of ["useSteady"]) document.getElementById(id).click(); true`);
    await setFace({ cx: 320, top: 73, h: 160, w: 120 });
    await waitFor(`window.__breath2().locked && !document.getElementById("measure").disabled`, "固定(手ぶれ、鼻)", 15000);
    await sleep(600); await click("measure"); await waitFor(`window.__breath2().measuring`, "開始(手ぶれ、鼻)", 8000);
    await waitFor(`!window.__breath2().measuring`, "終わり(手ぶれ、鼻)", 90000); await sleep(300);
    const n = await st();
    console.log("   (参考) 鼻すじあり: 補正あり " + JSON.stringify(n.lastFix) + " コマ数 " + n.lastRaw.neck.frames + " / 30秒");
    check("SH10 鼻すじの動きと射影にも、補正の結果が付く", !!n.lastFix?.extras && "bridge" in n.lastFix.extras && "bridgeProj" in n.lastFix.extras && /\n補正 /.test(await text("#cNowBridge")) && /\n補正 /.test(await text("#cNowBridgeProj")), JSON.stringify([n.lastFix, await text("#cNowBridge"), await text("#cNowBridgeProj")]));
    const p = await measureShake("shoulder", true, 10);
    check("SH5 無地の背景では、補正せず、台に置くように伝える。補正なしの測定は続く", p.during.measuring && p.during.measuringShoulders.length === 2 && !p.during.shaking.usable && /スマホを台に置いてください/.test(await text("#measureNote")), JSON.stringify(p.during.shaking) + (await text("#measureNote")));
    await waitFor(`!window.__breath2().measuring`, "終わり(無地)", 40000); await sleep(300);
    check("SH6 その時、補正の列は「測れません」", (await text("#cNowSteady")) === "右 測れません\n左 測れません", await text("#cNowSteady"));
    const off = await measureShake("shake", false, 10);
    check("SH7 オフの時は、背景を追わない", off.during.measuring && off.during.shaking === null);
    await click("cancel"); await sleep(300);
  }

  }
  if (want("枠")) {
  // ---- カメラの映す広さ ----
  {
    const open = async (q) => { await load(q); await waitFor(`/映像: /.test(document.getElementById("cameraInfo").textContent)`, "映像の大きさ " + q); await sleep(300); return ev(`({ info: document.getElementById("cameraInfo").textContent, asked: window.__asked, swap: document.getElementById("cameraSwap").hidden ? null : document.getElementById("cameraSwap").getAttribute("href"), over: document.documentElement.scrollWidth })`); };
    const pc = await open("?gum=phone&fake=1");
    check("CW1 PC では、今までどおり 16:9 を頼み、ズームは変えず、見比べのリンクも出ない", pc.asked.height.ideal === 720 && !pc.asked.facingMode && pc.info === "映像: 720 × 1280(16:9)" && pc.swap === null, JSON.stringify(pc));
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const phone = await open("?gum=phone&fake=1");
    check("CW2 スマホでは、内側カメラの 4:3 を頼み、ズームを最小にして、大きさと範囲を出す", phone.asked.height.ideal === 960 && phone.asked.facingMode.ideal === "user" && phone.info === "映像: 720 × 960(4:3) / ズーム: 今 1(範囲 1〜4)" && phone.swap === "?camera=old" && phone.over <= 390, JSON.stringify(phone));
    const old = await open("?gum=phone&fake=1&camera=old");
    check("CW3 ?camera=old では、前の映し方になり、戻すリンクが出る", old.asked.height.ideal === 720 && old.swap === "?camera=wide", JSON.stringify(old));
    const real = await open("?fake=1");
    check("CW4 ブラウザーのカメラの機能(偽のカメラ)でも、4:3 の頼みが通って、映る", /^映像: \d+ × \d+\(4:3\) \/ ズーム: /.test(real.info), JSON.stringify(real));
    if (process.env.SHOT) { const s = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(path.join(process.env.SHOT, "camera.png"), Buffer.from(s.result.data, "base64")); }
    await send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  }

  await load("?gum=deny&fake=1");
  check("R5 指定しなければ、測定は15秒", /測定開始\(15秒\)/.test(await text("#measure")), await text("#measure"));
  await load("?gum=deny&fake=1");
  check("M17 射影の欄は、測定の前は「測定していません」", (await ev(`["projNeckNote","projNotchNote","projRightNote","projLeftNote","projBridgeNote"].every((id) => document.getElementById(id).textContent === "測定していません")`)));
  check("M20 測定の前は、比較の表は「—」", (await text("#cNowWave")) === "—" && (await text("#cAvgProj")) === "—" && (await text("#cAvgShProj")) === "—");
  check("M13 測定の前は、「測定していません」", (await text("#waveNeckNote")) === "測定していません" && (await text("#waveNotchNote")) === "測定していません");
  await waitFor(`/許可されていません/.test(document.getElementById("status").textContent)`, "許可なしの文");
  check("C1 カメラが許可されない時は、理由が出て、測定開始は押せない", await ev(`document.getElementById("measure").disabled`));
  }
  check("C2 外部への通信がない", [...hosts].every((h) => h === "127.0.0.1:" + HTTP_PORT), [...hosts].join(" "));
  check("C3 画面のエラーがない", pageErrors.length === 0, pageErrors.join(" | "));
} catch (e) {
  check("試験が、最後まで進む", false, e.message);
} finally {
  await cleanup();
}
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
