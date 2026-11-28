// app.js — カメラ、顔の点、首の枠と胸骨上窩の枠、特徴点の表示。計算は guide.mjs と track.mjs。
import { createFaceLandmarker } from "./face_setup.mjs";
import { TR, toGray, blur, createTracker } from "./track.mjs";
import { FACE, NAMES, newLock, stepLock, neckArea, twoBoxes, inflate, toBox, smoothArea, areaMoved, strengthOf, countPoints, minScoreFromSlider, sliderFromMinScore, guideText } from "./guide.mjs";
import { COLLAR, collarArea, findCollarWithSkin, skinReference, skinMap, collarText, shareAbove, shareText, smoothLine } from "./collar.mjs";

export const VERSION = "S3-襟5";
const POINTS = { ...TR, maxPoints: 150, grid: 14, minDist: 6 };   // 追跡の設定(点を多めに、細かく散らす)
const DEFAULT_MIN_SCORE = 0.6;
const RESELECT_MS = 3000, DETECT_MS = 100, FACE_HOLD_MS = 500, COLLAR_MS = 150, COLLAR_HOLD_MS = 500;
const SKIN_POINTS = [151, 50, 280], PATCH = 10;   // 肌の色の見本を取る顔の点(額と、左右の頬)と、見本の大きさ
const COLORS = { strong: "#3ddc84", mid: "#ffd54f", weak: "#e57cff", lost: "#ff5252" };
const FRAMES = { neck: { color: "#4da3ff", label: "首", dash: false }, notch: { color: "#ffab40", label: "胸骨上窩", dash: false }, wide: { color: "#4da3ff", label: "全体", dash: true } };

const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d");
const crop = document.createElement("canvas"), cctx = crop.getContext("2d", { willReadFrequently: true });
const small = document.createElement("canvas"), sctx = small.getContext("2d", { willReadFrequently: true });
const patch = document.createElement("canvas"), pctx = patch.getContext("2d", { willReadFrequently: true });
patch.width = patch.height = PATCH;
// areas: 顔に合わせた枠の位置(なめらかに追う)。lock: 枠の固定。sels: 枠ごとの、選んだ点と追跡
const state = { model: null, face: null, faceAt: 0, wide: false, areas: {}, sels: {}, lock: newLock(), collar: null, collarAt: 0, skin: null, detectAt: 0, paused: false, minScore: DEFAULT_MIN_SCORE, camera: "カメラを準備しています", modelText: "顔の部品を準備しています" };

const keys = () => (state.wide ? ["wide"] : ["neck", "notch"]);
const shown = (key) => (state.lock.locked ? state.lock.fixed[key] : state.areas[key]);   // 画面に出す枠(固定中は、固定した位置)
const showStatus = () => { $("status").textContent = state.camera + " / " + state.modelText; };
const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return cameraError({ name: "NotSupportedError" });
  const slow = setTimeout(() => { state.camera = "カメラの許可の確認が出ていたら、「許可」を選んでください"; showStatus(); }, 6000);
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false }); }
    catch (e) { if (e.name !== "OverconstrainedError") throw e; stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    video.srcObject = stream;
    stream.getVideoTracks()[0]?.addEventListener("ended", () => { state.camera = "カメラが止まりました。ページを読み込み直してください"; $("pause").disabled = true; showStatus(); });
    video.play().catch(() => {});
  } catch (e) { cameraError(e); } finally { clearTimeout(slow); }
}

function cameraError(e) {
  state.camera = { NotAllowedError: "カメラが許可されていません。アドレス欄のカメラの印から、許可してください", NotFoundError: "カメラが見つかりません", NotReadableError: "カメラが使えません。ほかのアプリがカメラを使っていないか確かめてください", NotSupportedError: "このブラウザーでは、カメラが使えません" }[e.name] || "カメラが使えません(" + e.name + ")";
  showStatus(); setText("guide", state.camera);
}

async function loadModel() {
  try {
    state.model = window.__FACE_FAKE__ || (await createFaceLandmarker());
    state.modelText = "顔の部品の準備ができました";
  } catch (e) { console.error(e); state.modelText = "顔の部品の準備に失敗しました"; }
  showStatus();
}

function ensureSize() {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return false;
  if (overlay.width !== w || overlay.height !== h) {
    overlay.width = w; overlay.height = h; state.areas = {}; state.sels = {}; state.lock = newLock();
    state.camera = "カメラが映っています(" + w + " × " + h + ")"; showStatus();
    $("pause").disabled = false;
  }
  return true;
}

function grab(box) {
  if (crop.width !== box.w || crop.height !== box.h) { crop.width = box.w; crop.height = box.h; }
  cctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return blur(toGray(cctx.getImageData(0, 0, box.w, box.h).data, box.w, box.h), box.w, box.h);
}

// 1つの枠の点を、選び直す。点は、枠より少し広く切り出して選ぶ(枠のふちの近くも使える)
function select(key, now) {
  const box = toBox(shown(key), overlay.width, overlay.height);
  if (!box) { delete state.sels[key]; return; }
  const cut = inflate(box, POINTS.margin, overlay.width, overlay.height);
  const tracker = createTracker(grab(cut), cut.w, cut.h, { ...POINTS, minScore: state.minScore });
  state.sels[key] = { box, cut, area: { ...shown(key) }, tracker, at: now, points: tracker.positions() };
}

// 顔の点から、いま表示する枠の位置を決める
function placeAreas(smooth) {
  const vw = overlay.width, vh = overlay.height;
  const next = state.wide ? { wide: neckArea(state.face, vw, vh) } : twoBoxes(state.face, vw, vh);
  for (const key of keys()) {
    const area = next ? (smooth ? smoothArea(state.areas[key], next[key]) : next[key]) : null;
    if (area) state.areas[key] = area; else { delete state.areas[key]; delete state.sels[key]; }
  }
}

function detect(now) {
  state.detectAt = now;
  const lm = state.model.detectForVideo(video, now)?.faceLandmarks?.[0] || null;
  if (lm) { state.face = lm; state.faceAt = now; placeAreas(true); }
  else if (now - state.faceAt > FACE_HOLD_MS) { state.face = null; state.areas = {}; }   // 一瞬の見失いは、そのまま
}

const videoPoints = (sel) => sel.points.map((p) => ({ x: sel.cut.x + p.x, y: sel.cut.y + p.y, ok: p.ok, score: p.score }));

// 顔の頬と額から、肌の色の見本を取る(顔が一瞬見えない時は、前の見本を使う)
function sampleSkin() {
  const lm = state.face;
  if (!lm || SKIN_POINTS.some((i) => !lm[i])) return;
  const side = Math.max(6, Math.abs(lm[454].x - lm[234].x) * overlay.width * 0.08);
  const patches = SKIN_POINTS.map((i) => {
    pctx.drawImage(video, lm[i].x * overlay.width - side / 2, lm[i].y * overlay.height - side / 2, side, side, 0, 0, PATCH, PATCH);
    return pctx.getImageData(0, 0, PATCH, PATCH).data;
  });
  const next = skinReference(patches), prev = state.skin;
  if (next) state.skin = prev ? { r: prev.r + (next.r - prev.r) * 0.3, g: prev.g + (next.g - prev.g) * 0.3, tol: prev.tol + (next.tol - prev.tol) * 0.3 } : next;
}

// 襟の線を探す。範囲は、首の枠(固定中は固定した位置)から決める
function updateCollar(now) {
  state.collarAt = now;
  const area = state.wide ? null : collarArea(shown("neck"));
  const box = area && toBox(area, overlay.width, overlay.height);
  if (!box) { state.collar = null; return; }
  // 横幅をそろえて縮めてから、白黒にする(速く、ざらつきに強くなる)
  const w = COLLAR.width, h = Math.max(1, Math.round((box.h * w) / box.w));
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  sctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, w, h);
  const rgba = sctx.getImageData(0, 0, w, h).data;
  sampleSkin();
  const res = findCollarWithSkin(blur(toGray(rgba, w, h), w, h), state.skin && skinMap(rgba, w, h, state.skin), w, h);
  const prev = state.collar;
  // 条件に合う線(実線)が出た直後に、一瞬だけ合わなくなった時は、前の線を残す(ちらつきを防ぐ)
  if (prev?.sure && !res.sure && now - prev.at <= COLLAR_HOLD_MS) return;
  if (res.found) {
    // 縮めた画像の線を、前の線となめらかにつないでから、映像の画素に戻す
    const same = prev && Math.abs(prev.box.x - box.x) < 8 && Math.abs(prev.box.y - box.y) < 8 && prev.box.w === box.w;
    const ys = smoothLine(same ? prev.ys : null, res.ys);
    state.collar = { box, ys, at: now, mode: res.mode, sure: res.sure, why: res.why, above: res.above, below: res.below, points: ys.map((y, i) => ({ x: box.x + ((i + 0.5) * box.w) / w, y: box.y + ((y + 0.5) * box.h) / h })) };
  } else state.collar = null;
}

function drawCollar(k) {
  const pts = state.collar?.points;
  if (!pts) return;
  octx.strokeStyle = "#00e5ff"; octx.lineWidth = 3 * k; octx.setLineDash(state.collar.sure ? [] : [7 * k, 6 * k]); octx.beginPath();
  pts.forEach((p, i) => (i ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y)));
  octx.stroke(); octx.setLineDash([]);
}

// 固定の判定を進める。固定した時と解除した時は、点を選び直す
function updateLock(now) {
  const { neck, notch } = state.areas;
  const usable = !state.wide && neck && notch && toBox(neck, overlay.width, overlay.height) && toBox(notch, overlay.width, overlay.height);
  const was = state.lock.locked;
  state.lock = stepLock(state.lock, usable ? { neck, notch } : null, now);
  if (was !== state.lock.locked) state.sels = {};
}

// 枠の肌の割合(襟の線より上の面積の割合)。2つの枠の画面だけ
const skinShare = (key) => (key === "wide" || !shown(key) ? null : shareAbove(shown(key), state.collar?.points));

function drawFrame(key, area, k) {
  const f = FRAMES[key], locked = state.lock.locked;
  octx.strokeStyle = f.color; octx.lineWidth = (locked ? 5 : 2.5) * k; octx.setLineDash(f.dash ? [10 * k, 6 * k] : []);
  octx.strokeRect(area.x, area.y, area.w, area.h); octx.setLineDash([]);
  // 映像は左右反転して見せるので、文字は、あらかじめ反転して描く(画面では、枠の左端から、読める向きで出る)
  // 胸骨上窩の文字は、枠の下に出す(上の首の枠と重ならないように)
  octx.save(); octx.translate(area.x + area.w, key === "notch" ? area.y + area.h + 16 * k : area.y - 5 * k); octx.scale(-1, 1);
  octx.font = "bold " + Math.round(15 * k) + "px sans-serif"; octx.fillStyle = f.color; octx.fillText(f.label + (locked ? "(固定)" : ""), 0, 0); octx.restore();
}

function render() {
  const k = overlay.width / Math.max(1, overlay.clientWidth);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const regions = [], lines = [];
  for (const key of keys()) {
    const area = shown(key), sel = state.sels[key];
    if (area) drawFrame(key, area, k);
    if (sel) {
      for (const p of videoPoints(sel)) {
        const r = 2.4 * k;
        if (p.ok) { octx.fillStyle = COLORS[strengthOf(p.score)]; octx.beginPath(); octx.arc(p.x, p.y, r, 0, 2 * Math.PI); octx.fill(); }
        else { octx.strokeStyle = COLORS.lost; octx.lineWidth = 1.5 * k; octx.beginPath(); octx.moveTo(p.x - r, p.y - r); octx.lineTo(p.x + r, p.y + r); octx.moveTo(p.x + r, p.y - r); octx.lineTo(p.x - r, p.y + r); octx.stroke(); }
      }
    }
    const c = sel ? countPoints(sel.points) : null;
    if (area) regions.push({ key, area, box: toBox(area, overlay.width, overlay.height), counts: c });
    lines.push(NAMES[key] + ": " + (c ? c.total + " 個(強 " + c.strong + " / 中 " + c.mid + " / 弱 " + c.weak + " / 見失い " + c.lost + ")" : "—"));
  }
  drawCollar(k);
  if (!state.wide) lines.push(collarText(state.collar));
  if (state.face) {
    octx.fillStyle = "#fff";
    for (const i of Object.values(FACE)) { octx.beginPath(); octx.arc(state.face[i].x * overlay.width, state.face[i].y * overlay.height, 3.5 * k, 0, 2 * Math.PI); octx.fill(); }
  }
  setText("counts", lines.join("\n"));
  showSkin();
  if (video.srcObject) setText("guide", guideText({ modelReady: !!state.model, hasFace: !!state.face, regions, paused: state.paused, locked: state.lock.locked }));
}

// 右の欄に、2つの枠の肌の割合を大きく出す(「首のあたり全体」の画面では隠す)
function showSkin() {
  $("skin").hidden = state.wide;
  for (const [key, id] of [["neck", "skinNeck"], ["notch", "skinNotch"]]) {
    const share = skinShare(key);
    setText(id, shareText(share, true));
    setText(id + "Note", share !== null && !state.collar.sure ? "参考(点線の線で計算)" : "");
  }
}

function schedule() { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onFrame); }

function onFrame(now) {
  schedule();
  if (state.paused || video.readyState < 2 || !ensureSize()) return;
  if (state.model && now - state.detectAt >= DETECT_MS) detect(now);
  updateLock(now);
  for (const key of keys()) {
    const area = shown(key), sel = state.sels[key];
    // 固定中は、固定した時に選んだ点を、追い続ける(選び直さない)
    if (!area) delete state.sels[key];
    else if (!sel || (!state.lock.locked && (now - sel.at >= RESELECT_MS || areaMoved(sel.area, area)))) select(key, now);
    else { sel.tracker.update(grab(sel.cut)); sel.points = sel.tracker.positions(); }
  }
  if (now - state.collarAt >= COLLAR_MS) updateCollar(now);
  render();
}

// いまの映像(止めている時は、止まったコマ)で、すべての枠の点を選び直す
function reselectAll() {
  if (video.readyState < 2) return;
  for (const key of keys()) if (shown(key)) select(key, performance.now());
}

$("pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("pause").textContent = state.paused ? "再開" : "止める";
  if (state.paused) video.pause();
  else {
    if (!state.lock.locked) { state.lock = newLock(); for (const s of Object.values(state.sels)) s.at = -Infinity; }   // 止めていた時間は、数えない
    else state.lock = { ...state.lock, awaySince: null };
    video.play().catch(() => {});
  }
  render();
});
const showThreshold = () => { $("threshold").textContent = "強さの下限: " + state.minScore.toFixed(2) + "(最初は " + DEFAULT_MIN_SCORE.toFixed(2) + ")"; };
$("slider").addEventListener("input", () => { state.minScore = minScoreFromSlider(Number($("slider").value)); showThreshold(); reselectAll(); render(); });
$("wide").addEventListener("change", () => {
  state.wide = $("wide").checked; state.areas = {}; state.sels = {}; state.lock = newLock(); state.collar = null;
  if (state.face) { placeAreas(false); reselectAll(); }
  render();
});

window.__breath2 = () => ({
  model: !!state.model, wide: state.wide, paused: state.paused, minScore: state.minScore, locked: state.lock.locked,
  collar: state.collar && state.collar.points.map((p) => ({ ...p })),
  collarInfo: state.collar && { mode: state.collar.mode, sure: state.collar.sure, why: [...state.collar.why], above: state.collar.above, below: state.collar.below },
  regions: Object.fromEntries(keys().filter((k) => shown(k)).map((k) => {
    const s = state.sels[k];
    return [k, { area: { ...shown(k) }, skin: skinShare(k), selectedAt: s ? s.at : null, box: s ? { ...s.box } : null, points: s ? videoPoints(s) : null, counts: s ? countPoints(s.points) : null }];
  })),
});
$("slider").value = String(sliderFromMinScore(DEFAULT_MIN_SCORE));
$("wide").checked = false;
showThreshold();
$("version").textContent = "版: " + VERSION;
showStatus();
schedule();
startCamera();
loadModel();
