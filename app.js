// app.js — カメラ、顔の点、首のあたりの範囲、特徴点の表示。計算は guide.mjs と track.mjs。
import { createFaceLandmarker } from "./face_setup.mjs";
import { TR, toGray, blur, createTracker } from "./track.mjs";
import { FACE, neckArea, toBox, smoothArea, areaMoved, strengthOf, countPoints, minScoreFromSlider, sliderFromMinScore, guideText } from "./guide.mjs";

export const VERSION = "S1";
const POINTS = { ...TR, maxPoints: 150, grid: 14, minDist: 8 };   // 追跡の設定(点を多めに、細かく散らす)
const DEFAULT_MIN_SCORE = 0.6;
const RESELECT_MS = 3000, DETECT_MS = 100, FACE_HOLD_MS = 500;
const COLORS = { strong: "#3ddc84", mid: "#ffd54f", weak: "#e57cff", lost: "#ff5252" };

const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d");
const crop = document.createElement("canvas"), cctx = crop.getContext("2d", { willReadFrequently: true });
const state = { model: null, face: null, faceAt: 0, area: null, sel: null, detectAt: 0, paused: false, minScore: DEFAULT_MIN_SCORE, camera: "カメラを準備しています", modelText: "顔の部品を準備しています" };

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
    overlay.width = w; overlay.height = h; state.area = null; state.sel = null;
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

// 首のあたりの点を、選び直す
function select(now) {
  const box = toBox(state.area, overlay.width, overlay.height);
  if (!box) { state.sel = null; return; }
  const tracker = createTracker(grab(box), box.w, box.h, { ...POINTS, minScore: state.minScore });
  state.sel = { box, area: { ...state.area }, tracker, at: now, points: tracker.positions() };
}

function detect(now) {
  state.detectAt = now;
  const lm = state.model.detectForVideo(video, now)?.faceLandmarks?.[0] || null;
  if (lm) { state.face = lm; state.faceAt = now; state.area = smoothArea(state.area, neckArea(lm, overlay.width, overlay.height)); }
  else if (now - state.faceAt > FACE_HOLD_MS) { state.face = null; state.area = null; }   // 一瞬の見失いは、そのまま
}

function render() {
  const k = overlay.width / Math.max(1, overlay.clientWidth);
  octx.clearRect(0, 0, overlay.width, overlay.height);
  if (state.area) {
    octx.strokeStyle = "#4da3ff"; octx.lineWidth = 2.5 * k; octx.setLineDash([10 * k, 6 * k]);
    octx.strokeRect(state.area.x, state.area.y, state.area.w, state.area.h); octx.setLineDash([]);
  }
  if (state.face) {
    octx.fillStyle = "#fff";
    for (const i of Object.values(FACE)) { octx.beginPath(); octx.arc(state.face[i].x * overlay.width, state.face[i].y * overlay.height, 3.5 * k, 0, 2 * Math.PI); octx.fill(); }
  }
  const sel = state.sel;
  if (sel) {
    for (const p of sel.points) {
      const x = sel.box.x + p.x, y = sel.box.y + p.y, r = 2.6 * k;
      if (p.ok) { octx.fillStyle = COLORS[strengthOf(p.score)]; octx.beginPath(); octx.arc(x, y, r, 0, 2 * Math.PI); octx.fill(); }
      else { octx.strokeStyle = COLORS.lost; octx.lineWidth = 1.5 * k; octx.beginPath(); octx.moveTo(x - r, y - r); octx.lineTo(x + r, y + r); octx.moveTo(x + r, y - r); octx.lineTo(x - r, y + r); octx.stroke(); }
    }
  }
  const counts = sel ? countPoints(sel.points) : null;
  setText("counts", counts ? "点: " + counts.total + " 個\n強い " + counts.strong + " / 中 " + counts.mid + " / 弱い " + counts.weak + " / 見失い " + counts.lost : "点: —");
  if (video.srcObject) setText("guide", guideText({ modelReady: !!state.model, hasFace: !!state.face, area: state.area, counts, paused: state.paused }));
}

function schedule() { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onFrame); }

function onFrame(now) {
  schedule();
  if (state.paused || video.readyState < 2 || !ensureSize()) return;
  if (state.model && now - state.detectAt >= DETECT_MS) detect(now);
  if (!state.area) state.sel = null;
  else if (!state.sel || now - state.sel.at >= RESELECT_MS || areaMoved(state.sel.area, state.area)) select(now);
  else { state.sel.tracker.update(grab(state.sel.box)); state.sel.points = state.sel.tracker.positions(); }
  render();
}

$("pause").addEventListener("click", () => {
  state.paused = !state.paused;
  $("pause").textContent = state.paused ? "再開" : "止める";
  if (state.paused) video.pause(); else { if (state.sel) state.sel.at = -Infinity; video.play().catch(() => {}); }
  render();
});

const showThreshold = () => { $("threshold").textContent = "強さの下限: " + state.minScore.toFixed(2) + "(最初は " + DEFAULT_MIN_SCORE.toFixed(2) + ")"; };
$("slider").addEventListener("input", () => {
  state.minScore = minScoreFromSlider(Number($("slider").value));
  showThreshold();
  if (state.area && video.readyState >= 2) select(performance.now());   // 止めている時も、すぐ選び直す
  render();
});

window.__breath2 = () => ({ model: !!state.model, area: state.area && { ...state.area }, box: state.sel && { ...state.sel.box }, points: state.sel ? state.sel.points.map((p) => ({ ...p })) : null, counts: state.sel ? countPoints(state.sel.points) : null, paused: state.paused, minScore: state.minScore });
$("slider").value = String(sliderFromMinScore(DEFAULT_MIN_SCORE));
showThreshold();
$("version").textContent = "版: " + VERSION;
showStatus();
schedule();
startCamera();
loadModel();
