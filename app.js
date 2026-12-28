// app.js — カメラ、顔の点、首の枠と胸骨上窩の枠、特徴点、襟の線、呼吸の測定。計算は guide / track / collar / shoulder / measure / breath / projection / shoulder_track / nose / pose。
import { OLD_VIDEO, WIDE_VIDEO, useWide, widestZoom, cameraText } from "./camera.mjs";
import { createFaceLandmarker } from "./face_setup.mjs";
import { createSelfieSegmenter } from "./segment_setup.mjs";
import { createPose } from "./pose_setup.mjs";
import { posePoints, poseText } from "./pose.mjs";
import { SIDES, SIDE_NAMES, searchBox, personMask, findSide, shoulderText, bandRegion, holdBands, bandText } from "./shoulder.mjs";
import { shoulderTarget, nearBox, findNear } from "./shoulder_near.mjs";
import { TR, toGray, blur, createTracker } from "./track.mjs";
import { FACE, NAMES, LOCK, faceFrame, boxesShift, newLock, stepLock, neckArea, twoBoxes, inflate, toBox, smoothArea, areaMoved, strengthOf, countPoints, minScoreFromSlider, sliderFromMinScore, guideText, headGuide, headHint } from "./guide.mjs";
import { COLLAR, collarArea, findCollarWithSkin, skinReference, skinMap, collarText, shareAbove, shareText, smoothLine } from "./collar.mjs";
import { scoreText, BR, analyze, tilt } from "./breath.mjs";
import { bandBox, createShoulderTracker } from "./shoulder_track.mjs";
import { smallSize, backgroundFilter, createShake, createSteadyShoulder, shakeSummary, sameAsShake, fixedSameAsShake, steadyTransform, shakeText, compareSteady } from "./shake.mjs";
import { bridgeRegion, createBridgeTracker } from "./nose.mjs";
import { PLACES, defaultPlaces, readPlaces, usedSides, usesBody, anyPlace, placesText, hiddenParts } from "./places.mjs";
import { createProjection } from "./projection.mjs";
import { MERGE, collectItems, mergeRates, mergeText } from "./merge.mjs";
import { MEASURE, KEYS, pointFilter, lineWarning, resultText, waveText, projectionText, bandFilter, circlesFilter, compareShoulderProj, compareBridgeProj, rateLabel, compareText, shoulderWaveText, compareShoulder, extraWaveText, extraResultText, compareExtra, peakLabel, fixedLabel } from "./measure.mjs";

export const VERSION = "M2-34";
const PARAMS = new URLSearchParams(location.search);
const REC_SEC = Math.min(120, Math.max(10, Number(PARAMS.get("sec")) || MEASURE.seconds));   // ?sec= は試験用
const PREP_SEC = Math.min(10, Math.max(0, PARAMS.get("prep") ? Number(PARAMS.get("prep")) || 0 : MEASURE.prepare));   // ?prep= は試験用
const TOUCH = matchMedia("(pointer: coarse)").matches;   // スマホ、タブレット
const WIDE_CAMERA = useWide(PARAMS.get("camera"), TOUCH);   // スマホでは 4:3 と最小のズーム
const POINTS = { ...TR, maxPoints: 150, grid: 14, minDist: 6 };   // 追跡の設定(点を多めに、細かく散らす)
const DEFAULT_MIN_SCORE = 0.6;
const RESELECT_MS = 3000, DETECT_MS = 100, FACE_HOLD_MS = 500, COLLAR_MS = 150, COLLAR_HOLD_MS = 500;
const SHOULDER_MS = 250;   // 肩の線を調べる間隔(測定中は、調べない)
const POSE_MS = 250, POSE_COLOR = "#ff4081";   // 姿勢の点を調べる間隔(測定中は、調べない)と、色
const SKIN_POINTS = [151, 50, 280], PATCH = 10;   // 肌の色の見本を取る顔の点(額と、左右の頬)と、見本の大きさ
const COLORS = { strong: "#3ddc84", mid: "#ffd54f", weak: "#e57cff", lost: "#ff5252" };
const FRAMES = { neck: { color: "#4da3ff", label: "首", dash: false }, notch: { color: "#ffab40", label: "胸骨上窩", dash: false }, wide: { color: "#4da3ff", label: "全体", dash: true } };

const $ = (id) => document.getElementById(id);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d");
const view = $("view"), vctx = view.getContext("2d");   // 映像を、描いて見せる板
// 映像の見せ方: 標準は、画面の板(canvas)に描いて見せる。アドレスの末尾に ?view=video を付けると、今までの <video> の表示
const VIEW_CANVAS = new URLSearchParams(location.search).get("view") !== "video";
$("stage").classList.toggle("viewcanvas", VIEW_CANVAS);
view.width = 640; view.height = 480;   // 映像が来るまでの、仮の大きさ(4:3)
const crop = document.createElement("canvas"), cctx = crop.getContext("2d", { willReadFrequently: true });
const small = document.createElement("canvas"), sctx = small.getContext("2d", { willReadFrequently: true });
const patch = document.createElement("canvas"), pctx = patch.getContext("2d", { willReadFrequently: true });
patch.width = patch.height = PATCH;
// areas: 顔に合わせた枠の位置(なめらかに追う)。lock: 枠の固定。sels: 枠ごとの、選んだ点と追跡
const state = { hideDetails: true, steady: TOUCH, person: null, use: defaultPlaces(), model: null, face: null, faceAt: 0, wide: false, areas: {}, sels: {}, lock: newLock(), measure: null, prep: null, last: null, collar: null, collarAt: 0, skin: null, detectAt: 0, paused: false, minScore: DEFAULT_MIN_SCORE, camera: "カメラを準備しています", modelText: "顔の部品を準備しています", segment: null, segText: "肩の部品を準備しています", shoulders: null, shoulderAt: 0, pose: null, poseText: "姿勢の部品を準備しています", poseFind: null, poseAt: 0, bands: {}, specLabels: {} };

const keys = () => (state.wide ? ["wide"] : ["neck", "notch"]);
const activeKeys = () => (state.wide ? ["wide"] : KEYS.filter((key) => state.use[key]));   // そのうち、使う枠
const shown = (key) => (state.lock.locked ? state.lock.fixed[key] : state.areas[key]);   // 画面に出す枠(固定中は、固定した位置)
const showStatus = () => { $("status").textContent = state.camera + " / " + state.modelText + " / " + state.segText + " / " + state.poseText; };
const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

const showCamera = () => setText("cameraInfo", cameraText(video.videoWidth, video.videoHeight, WIDE_CAMERA, state.zoom));   // state.zoom: 調べるまでは undefined

async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) return cameraError({ name: "NotSupportedError" });
  const slow = setTimeout(() => { state.camera = "カメラの許可の確認が出ていたら、「許可」を選んでください"; showStatus(); }, 6000);
  try {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: WIDE_CAMERA ? WIDE_VIDEO : OLD_VIDEO, audio: false }); }
    catch (e) { if (e.name !== "OverconstrainedError") throw e; stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
    video.srcObject = stream;
    stream.getVideoTracks()[0]?.addEventListener("ended", () => { cancelMeasure("カメラが止まったので、中止しました"); state.camera = "カメラが止まりました。ページを読み込み直してください"; showStatus(); });
    video.play().catch(() => {});
    if (WIDE_CAMERA) widestZoom(stream.getVideoTracks()[0]).then((zoom) => { state.zoom = zoom; showCamera(); }).catch(console.warn);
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

// 人と背景を切り分ける部品。顔の部品の後に読み込む(同時に読み込まない)
async function loadSegmenter() {
  try {
    const skip = window.__FACE_FAKE__ && PARAMS.get("seg") !== "real";   // 試験用: 作り物の顔の時は、指定がなければ使わない
    state.segment = window.__SEG_FAKE__ || (skip ? () => null : await createSelfieSegmenter());
    state.segText = "肩の部品の準備ができました";
  } catch (e) { console.error(e); state.segText = "肩の部品の準備に失敗しました"; }
  showStatus();
}

// 姿勢の部品(肩などの点)。切り分けの部品の後に読み込む。失敗しても、ほかは使える
async function loadPose() {
  try {
    const skip = window.__FACE_FAKE__ && PARAMS.get("pose") !== "real";   // 試験用(上と同じ)
    state.poseFind = window.__POSE_FAKE__ || (skip ? () => null : await createPose());
    state.poseText = "姿勢の部品の準備ができました";
  } catch (e) { console.error(e); state.poseText = "姿勢の部品の準備に失敗しました"; }
  showStatus();
}

// 姿勢の点を調べる。肩の点は、肩の線の目安にも使う(updateShoulders)
function updatePose(now) {
  state.poseAt = now;
  state.pose = state.poseFind && !state.wide && usedSides(state.use).length ? posePoints(state.poseFind(video, now), overlay.width, overlay.height) : null;
}

// 肩の線を探す高さの範囲は、細い縦の点線。中間は、小さい輪。肩の点は大きく、名前を付ける。ほかの点は小さく描く。見え具合が低い肩は、塗らない
function drawPose(k) {
  octx.strokeStyle = POSE_COLOR; octx.lineWidth = 2 * k;
  for (const s of Object.values(state.shoulders || {})) if (s?.target) {
    const t = s.target;
    octx.setLineDash([3 * k, 4 * k]); octx.beginPath(); octx.moveTo(t.x, t.top); octx.lineTo(t.x, t.bottom); octx.stroke(); octx.setLineDash([]);
    octx.beginPath(); octx.arc(t.x, t.y, 4.5 * k, 0, 2 * Math.PI); octx.stroke();
  }
  for (const p of state.pose || []) {
    octx.beginPath(); octx.arc(p.x, p.y, (p.side ? 8 : 3) * k, 0, 2 * Math.PI);
    if (p.sure) { octx.fillStyle = POSE_COLOR; octx.fill(); }
    if (!p.side) continue;
    octx.strokeStyle = p.sure ? "#fff" : POSE_COLOR; octx.lineWidth = 2.5 * k; octx.stroke();
    // 文字は、映像の左右反転に合わせて、反転して描く(点の下に出す。帯の文字と重ならないように)
    octx.save(); octx.translate(p.x, p.y + 26 * k); octx.scale(-1, 1); octx.textAlign = "center";
    octx.font = "bold " + Math.round(14 * k) + "px sans-serif"; octx.lineWidth = 3 * k; octx.strokeStyle = "rgba(0,0,0,0.7)";
    const name = SIDE_NAMES[p.side] + "肩の点"; octx.strokeText(name, 0, 0); octx.fillStyle = POSE_COLOR; octx.fillText(name, 0, 0); octx.restore();
  }
}

// 肩の線を調べる。肩の点が信頼できる側は、肩の点からあごの上までの線のうち、肩の点とあごの中間に一番近い線を使う。そうでない側は、切り分けの部品でおおよその位置を決める
function updateShoulders(now) {
  state.shoulderAt = now;
  const vw = overlay.width, vh = overlay.height, face = !state.wide && state.face ? faceFrame(state.face, vw, vh) : null;
  const mask = face && state.segment && (usedSides(state.use).length || state.steady) ? state.segment(video, now) : null;   // 手ぶれの補正は、肩を測らない時も、人の場所を使う
  if (!mask) { state.shoulders = null; state.person = null; return; }
  const person = personMask(mask, { x: face.chin.x - (face.ux * face.fh) / 2, y: face.chin.y - (face.uy * face.fh) / 2 }, vw, vh);
  state.person = person;   // 手ぶれの補正で、背景の点を選ぶのに使う
  state.shoulders = Object.fromEntries(usedSides(state.use).map((side) => {
    const target = shoulderTarget(state.pose?.find((p) => p.side === side), face), near = target && nearBox(target, face, vw, vh);
    if (near) return [side, findNear(person, grab(near), near, target, face, vw, vh)];
    const box = searchBox(face, side, vw, vh);
    if (!box) return [side, null];
    const found = findSide(person, grab(box), box, vw, vh);
    return [side, { ...found, band: bandRegion(side, found, face) }];
  }));
  state.bands = holdBands(state.bands, state.shoulders, state.lock.locked);
}

// 画面に出す肩の領域(固定中は、固定した帯)
const shownBand = (side) => (state.wide ? null : state.lock.locked ? state.bands[side] : state.shoulders?.[side]?.band) || null;
const shownBands = () => Object.fromEntries(Object.keys(SIDES).map((side) => [side, shownBand(side)]));

function drawBands(k) {
  const locked = state.lock.locked;
  for (const side of Object.keys(SIDES)) {
    const b = shownBand(side);
    if (!b) continue;
    octx.strokeStyle = "#b2ff59"; octx.lineWidth = (locked ? 4 : 2) * k; octx.setLineDash(b.sure ? [] : [7 * k, 6 * k]); octx.beginPath();
    b.line.forEach((p, i) => (i ? octx.lineTo(p.x, p.y - b.half) : octx.moveTo(p.x, p.y - b.half)));
    for (let i = b.line.length - 1; i >= 0; i--) octx.lineTo(b.line[i].x, b.line[i].y + b.half);
    octx.closePath(); octx.stroke(); octx.setLineDash([]);
    // 文字は、映像の左右反転に合わせて、反転して描く(帯の上に出す)
    const right = b.line[b.line.length - 1];
    octx.save(); octx.translate(right.x, Math.min(...b.line.map((p) => p.y)) - b.half - 5 * k); octx.scale(-1, 1);
    octx.font = "bold " + Math.round(15 * k) + "px sans-serif"; octx.fillStyle = "#b2ff59"; octx.fillText(SIDE_NAMES[side] + "肩" + (locked ? "(固定)" : ""), 0, 0); octx.restore();
  }
}

function drawShoulders(k) {
  for (const s of Object.values(state.shoulders || {})) {
    if (!s?.points) continue;
    octx.strokeStyle = "#b2ff59"; octx.lineWidth = 3 * k; octx.setLineDash(s.sure ? [] : [7 * k, 6 * k]); octx.beginPath();
    s.points.forEach((p, i) => (i ? octx.lineTo(p.x, p.y) : octx.moveTo(p.x, p.y)));
    octx.stroke(); octx.setLineDash([]);
  }
}

// 測定中は、手ぶれの補正に使う背景の点を描く
const SHAKE_COLOR = "#40c4ff";
function drawShake(k) {
  for (const p of state.measure?.shake?.tracker.positions() || []) { octx.fillStyle = p.ok ? SHAKE_COLOR : COLORS.lost; octx.beginPath(); octx.arc(p.x, p.y, 3 * k, 0, 2 * Math.PI); octx.fill(); }
}

// オプションの方法の場所(測定の前は、顔の点の円。測定中は、追っている点。薄い点は、頭の動きを引くための基準)
function drawExtras(k) {
  for (const kind of EXTRA_KINDS) {
    const spec = EXTRAS[kind], n = state.measure?.extras[kind];
    if (n?.tracker) {
      for (const p of n.tracker.positions()) {
        octx.globalAlpha = p.ref ? 0.45 : 1; octx.fillStyle = p.ok ? spec.color : COLORS.lost;
        octx.beginPath(); octx.arc(p.x, p.y, (p.ref ? 1.4 : 2.2) * k, 0, 2 * Math.PI); octx.fill();
      }
      octx.globalAlpha = 1; continue;
    }
    const region = extraOn(kind) && !state.measure && !state.wide && spec.region(state.face, overlay.width, overlay.height);
    if (!region) continue;
    octx.strokeStyle = spec.color; octx.lineWidth = 2 * k;
    for (const c of spec.circles(region)) { octx.beginPath(); octx.arc(c.x, c.y, c.r, 0, 2 * Math.PI); octx.stroke(); }
  }
}

function ensureSize() {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return false;
  if (overlay.width !== w || overlay.height !== h) {
    cancelMeasure("映像の大きさが変わったので、中止しました");
    overlay.width = w; overlay.height = h; state.areas = {}; state.sels = {}; state.lock = newLock(); state.bands = {};
    state.camera = "カメラが映っています(" + w + " × " + h + ")"; showStatus(); showCamera();
  }
  return true;
}

function grab(box) {
  if (crop.width !== box.w || crop.height !== box.h) { crop.width = box.w; crop.height = box.h; }
  cctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return blur(toGray(cctx.getImageData(0, 0, box.w, box.h).data, box.w, box.h), box.w, box.h);
}

// カメラの動きを打ち消した切り出し。pose: createShake の pose()。映像の端の外は、動かす前の映像のまま
function grabSteady(box, pose) {
  if (crop.width !== box.w || crop.height !== box.h) { crop.width = box.w; crop.height = box.h; }
  cctx.drawImage(video, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  cctx.setTransform(...steadyTransform(pose, box));
  cctx.drawImage(video, 0, 0);
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  return blur(toGray(cctx.getImageData(0, 0, box.w, box.h).data, box.w, box.h), box.w, box.h);
}

// 映像の全体を、縮めて取る(手ぶれの補正で、背景の動きを見るため)
function grabSmall({ w, h }) {
  if (small.width !== w || small.height !== h) { small.width = w; small.height = h; }
  sctx.drawImage(video, 0, 0, w, h);
  return toGray(sctx.getImageData(0, 0, w, h).data, w, h);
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
  const usable = !state.wide && anyPlace(state.use) && neck && notch && activeKeys().every((key) => toBox(state.areas[key], overlay.width, overlay.height));   // 使わない枠は、画面の外でもよい
  const was = state.lock.locked;
  state.lock = stepLock(state.lock, usable ? { neck, notch } : null, now);
  if (was !== state.lock.locked) state.sels = {};
  state.bands = holdBands(state.bands, state.shoulders, state.lock.locked);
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

// 頭の位置の目安(点線のだ円)。枠が固定されるまで、測定の前だけ出す。文字は、映像の左右反転に合わせて、反転して描く
function drawHeadGuide(k) {
  const g = headGuide(overlay.width, overlay.height);
  octx.save();
  octx.strokeStyle = "rgba(255,255,255,0.75)"; octx.lineWidth = 2.5 * k; octx.setLineDash([10 * k, 8 * k]);
  octx.beginPath(); octx.ellipse(g.cx, g.cy, g.rx, g.ry, 0, 0, 2 * Math.PI); octx.stroke(); octx.setLineDash([]);
  octx.translate(g.cx, g.cy - g.ry - 8 * k); octx.scale(-1, 1);
  octx.font = "bold " + Math.round(14 * k) + "px sans-serif"; octx.textAlign = "center"; octx.fillStyle = "rgba(255,255,255,0.85)";
  octx.fillText("頭を、ここに合わせる", 0, 0);
  octx.restore();
}

function render() {
  const k = overlay.width / Math.max(1, overlay.clientWidth), show = !state.hideDetails;   // show: 計算結果(枠・点・線)を、映像の上に描くか
  octx.clearRect(0, 0, overlay.width, overlay.height);
  const regions = [], lines = [];
  for (const key of activeKeys()) {
    const area = shown(key), sel = state.sels[key];
    if (area && show) drawFrame(key, area, k);
    if (sel && show) {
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
  if (show) { drawCollar(k); drawShoulders(k); drawBands(k); drawExtras(k); drawPose(k); drawShake(k); }
  if (!state.wide && usesBody(state.use) && !state.lock.locked && !state.measure) drawHeadGuide(k);
  if (!state.wide && activeKeys().length) lines.push(collarText(state.collar));
  if (!state.wide && usedSides(state.use).length) lines.push(shoulderText(state.shoulders) + (state.measure ? "(測定中は更新しません)" : ""), bandText(shownBands(), state.lock.locked), poseText(state.pose), "肩の探し方: " + usedSides(state.use).map((side) => SIDE_NAMES[side] + " " + (!state.shoulders?.[side] ? "—" : state.shoulders[side].target ? "肩の点から(線 " + state.shoulders[side].lines + " 本)" : "今までの方法")).join(" / "));
  if (state.face && show) {
    octx.fillStyle = "#fff";
    for (const i of Object.values(FACE)) { octx.beginPath(); octx.arc(state.face[i].x * overlay.width, state.face[i].y * overlay.height, 3.5 * k, 0, 2 * Math.PI); octx.fill(); }
  }
  setText("counts", lines.join("\n"));
  showSkin();
  showBreath();
  const m = state.measure;
  if (state.prep) setText("guide", "準備中 あと " + Math.max(1, Math.ceil((state.prep.end - performance.now()) / 1000)) + " 秒\n" + (state.lock.locked ? "姿勢を整えて、カメラを見てください" : "動かずに、枠の固定を待ってください"));
  else if (m?.computing) setText("guide", "測定が終わりました。計算しています");
  else if (m) setText("guide", "測定中 残り " +(m.remain ?? REC_SEC) + " 秒" + (m.away ? "\n大きく動いたか、顔が見えません" : "\n話さず、動かないでください"));
  else if (video.srcObject) {
    const hint = !state.lock.locked && !state.wide && usesBody(state.use) && state.face ? headHint(state.face, overlay.width, overlay.height) : null;
    setText("guide", !state.wide && !anyPlace(state.use) ? "「測る位置を選ぶ」で、1つ以上選んでください" : guideText({ modelReady: !!state.model, hasFace: !!state.face, regions, locked: state.lock.locked, faceOnly: !state.wide && !activeKeys().length }) + (hint ? "\n" + hint : ""));
  }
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

// ---- 呼吸の測定(M1) ----
const canMeasure = () => !state.measure && !state.prep && state.lock.locked && !state.wide && anyPlace(state.use);
const enableControls = () => { $("slider").disabled = false; $("wide").disabled = false; };
const clearWaves = () => {
  for (const kind of EXTRA_KINDS) { showExtra(kind, null); showProj(kind, null); drawSpectrum(kind); }
  for (const side of Object.keys(SIDES)) { showShoulder(side, null); showProj(side, null); drawSpectrum(side); }
  for (const key of KEYS) {
    for (const kind of KINDS) { drawWave(key, null, kind); showWaveNote(key, kind === "wave" ? waveText(null) : IMAGE_METHODS[kind].text(null, null), kind); }
    drawSpectrum(key);
  }
};

// ボタンを押した後の準備。この間は、いつも通り枠を固定し直せる。終わった時に固定されていれば、測り始める
function startPrepare() {
  if (!canMeasure()) return;
  if (!PREP_SEC) return startMeasure();
  state.prep = { end: performance.now() + PREP_SEC * 1000 };
  state.last = null; clearWaves();
  setText("measureNote", "準備中です。" + PREP_SEC + " 秒の後に測り始めます");
  showTop();
}

// 画面の一番上(円と波形)を見せる。なめらかに動かすと、スマホでは途中で打ち消されることがあるので、すぐに移す
function showTop() {
  scrollTo(0, 0);
  requestAnimationFrame(() => scrollTo(0, 0));   // 欄の高さが変わった後にも、もう一度
}

function endPrepare() {
  state.prep = null;
  startMeasure();
  if (state.measure) return;
  enableControls();
  if (!state.lock.locked) setText("measureNote", "準備の終わりに枠が固定されていなかったので、開始しませんでした。動かずに、もう一度押してください");
}

const waveId = (key, kind) => kind + (key === "neck" ? "Neck" : "Notch");   // kind: "wave"(点の動き)、"proj"(縦の射影)
// どの位置も、動きと、縦の射影の2つで測る。首と胸骨上窩の射影は、終わりに1回だけ計算する
const IMAGE_METHODS = { proj: { make: createProjection, text: (total, r) => projectionText(total, r) } };
const KINDS = ["wave", ...Object.keys(IMAGE_METHODS)];
const showWaveNote = (key, text, kind = "wave") => setText(waveId(key, kind) + "Note", text);
const REFERENCE_COLOR = "#a0a0a0";

// result: analyze の結果(なければ、目盛りだけ)。参考の波は、灰色
function drawWave(key, result, kind = "wave", fixed = null) {
  drawCanvas($(waveId(key, kind)), result, FRAMES[key].color, fixed);
}

// 肩の線の波形の欄の名前
const SH_ID = { right: "shRight", left: "shLeft" }, SH_COLOR = "#b2ff59";
const showShoulder = (side, count, result = null, fixed = null) => { drawCanvas($(SH_ID[side]), result, SH_COLOR, fixed); setText(SH_ID[side] + "Note", shoulderWaveText(count, result)); };

// 肩と鼻すじの、縦の射影の波形の欄。total: 使える帯の数(測定していなければ null)
const PROJ_ID = { right: "projRight", left: "projLeft", bridge: "projBridge" };
const showProj = (name, total, result = null, fixed = null) => { drawCanvas($(PROJ_ID[name]), result, name === "bridge" ? EXTRAS.bridge.color : SH_COLOR, fixed); setText(PROJ_ID[name] + "Note", projectionText(total, result)); };
const PROJ_COLOR = "#ffd54f";   // 周波数のグラフの、射影の線の色

// 鼻すじを使う方法。id: 画面の欄の名前の終わり。keys: 呼吸の計算に渡す値
const EXTRAS = {
  bridge: { id: "Bridge", name: "鼻すじ", color: "#80cbc4", keys: ["y"], region: bridgeRegion, make: createBridgeTracker, circles: (r) => r.circles },
};
const EXTRA_KINDS = Object.keys(EXTRAS), extraOn = (kind) => state.use[kind];
const showExtra = (kind, n, result = null, fixed = null) => { const { id, color } = EXTRAS[kind]; drawCanvas($("wave" + id), result, color, fixed); setText("wave" + id + "Note", extraWaveText(n, result)); };
const analyzeExtra = (n, average) => analyze(n.samples, { ...BR, keys: EXTRAS[n.kind].keys, average });
// 鼻先と、鼻すじの上の方の、上下の差(鼻すじだけ。参考)
const analyzeNod = (n) => (n.usable && n.tracker.nodUsable ? analyze(n.samples.map((x) => ({ ...x, ok: x.nodOk })), { ...BR, keys: ["nod"] }) : null);
function startExtra(kind) {
  const spec = EXTRAS[kind], region = spec.region(state.face, overlay.width, overlay.height), tracker = region && spec.make(region, grab(region.box));
  const accept = region ? circlesFilter(region.circles, region.box) : null, proj = region ? createProjection(region.box.w, region.box.h, accept) : null;
  return { kind, region, cut: region?.box, tracker, found: !!region, count: tracker?.count || 0, refs: tracker?.refs || 0, usable: !!tracker?.usable, samples: [], accept, proj };
}

// 波形の出来の点数を、グラフのすぐ上に出す(欄の表示・非表示は、グラフと同じ class で決まる)
const FIXED_COLOR = "#ffffff";   // 手ぶれを補正した波の色
function showScore(c, result, fixed) {
  let el = $(c.id + "Score");
  if (!el) { el = document.createElement("p"); el.id = c.id + "Score"; el.className = ("score " + c.className).trim(); c.before(el); }
  const text = fixed ? "補正なし: " + scoreText(result) + "\n手ぶれ補正(白い線): " + fixedLabel(fixed) + " " + scoreText(fixed) : scoreText(result);
  if (el.textContent !== text) el.textContent = text;
}
function drawTrace(g, result, W, H, color, width, dash = []) {
  const wave = result.wave, fs = result.fs || 10, sorted = wave.map(Math.abs).sort((a, b) => a - b), scale = sorted[Math.floor(sorted.length * 0.98)] || 1;
  g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath();
  wave.forEach((v, i) => { const x = (i / fs / REC_SEC) * (W - 1), y = H / 2 - Math.max(-1.2, Math.min(1.2, v / scale)) * (H * 0.36); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.stroke(); g.setLineDash([]);
}
function drawCanvas(c, result, color, fixed = null) {
  showScore(c, result, fixed);
  const wave = result?.wave;
  const g = c.getContext("2d"), W = c.width, H = c.height;
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "#2c3746"; g.fillStyle = "#9aa8ba"; g.font = "13px sans-serif"; g.lineWidth = 1;
  for (let s = 0; s <= REC_SEC; s += 10) { const x = (s / REC_SEC) * (W - 1); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); g.fillText(s + "秒", Math.min(W - 30, x + 3), H - 5); }
  if (wave?.length) {
    if (result.reference) { g.fillStyle = REFERENCE_COLOR; g.fillText("参考", 6, 15); }
    drawTrace(g, result, W, H, result.reference ? REFERENCE_COLOR : color, 2.5);
  }
  if (fixed?.wave?.length) {
    g.fillStyle = FIXED_COLOR; g.fillText("白 = 手ぶれ補正", W - 110, 15);
    drawTrace(g, fixed, W, H, FIXED_COLOR, 1.5, fixed.reference ? [6, 5] : []);
  }
}

// 比べる方法。result: 測定の結果の中の名前。color: スペクトルのグラフの線の色
const METHODS = [{ result: "result", id: "Wave", color: "#ffffff" }, { result: "proj", id: "Proj", color: PROJ_COLOR }];

// 平均したスペクトル(毎分 3〜45 回)。方法ごとに、範囲の中のいちばん高い所を、同じ高さにそろえて重ねる
const SPEC = { from: 3, to: 45 }, SPEC_LABEL = 22;   // SPEC_LABEL: 山の数値1行の高さ
const METHOD_NAMES = { result: "点", proj: "射影" };
// グラフごとの、線にする方法。どれも、動きと射影の2本
const SPEC_GRAPHS = {
  ...Object.fromEntries(KEYS.map((key) => [key, { id: key === "neck" ? "specNeck" : "specNotch", series: () => METHODS.map((m) => ({ name: METHOD_NAMES[m.result], color: m.color, avg: state.last?.[key]?.[m.result]?.avg })) }])),
  ...Object.fromEntries(Object.keys(SIDES).map((side) => [side, { id: side === "right" ? "specRight" : "specLeft", series: () => [{ name: "肩", color: SH_COLOR, avg: state.last?.shoulders?.[side]?.avg }, ...(state.last?.steady?.[side]?.avg ? [{ name: "補正", color: SHAKE_COLOR, avg: { ...state.last.steady[side].avg, ok: false } }] : []), { name: "射影", color: PROJ_COLOR, avg: state.last?.sideProj?.[side]?.avg }] }])),
  ...Object.fromEntries(EXTRA_KINDS.map((kind) => [kind, { id: "spec" + EXTRAS[kind].id, series: () => [{ name: EXTRAS[kind].name, color: EXTRAS[kind].color, avg: state.last?.extras[kind]?.result?.avg }, { name: "射影", color: PROJ_COLOR, avg: state.last?.bridgeProj?.avg }] }])),
};
function drawSpectrum(key) {
  const graph = SPEC_GRAPHS[key], series = graph.series(), c = $(graph.id), g = c.getContext("2d"), W = c.width, H = c.height;
  const px = (bpm) => ((bpm - SPEC.from) / (SPEC.to - SPEC.from)) * (W - 1);
  const top0 = series.length * SPEC_LABEL + 8;   // 上は、数値を書く場所
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "#2c3746"; g.fillStyle = "#9aa8ba"; g.font = "16px sans-serif"; g.lineWidth = 1;
  for (let b = 10; b <= 40; b += 10) { g.beginPath(); g.moveTo(px(b), top0); g.lineTo(px(b), H); g.stroke(); g.fillText(b + "回", px(b) + 3, H - 5); }
  const labels = [];
  series.forEach((item, index) => {
    const avg = item.avg;
    if (!avg?.spectrum.power.length) return;
    const sp = tilt(avg.spectrum), pts = sp.freqs.map((f, k) => ({ bpm: f * 60, p: sp.power[k] })).filter((p) => p.bpm >= SPEC.from && p.bpm <= SPEC.to);
    const top = Math.max(...pts.filter((p) => p.bpm >= BR.lo * 60 && p.bpm <= BR.hi * 60).map((p) => p.p)) || 1;
    g.strokeStyle = item.color; g.lineWidth = series.length > 1 ? Math.max(1.5, 8 - 2.2 * index) : 3; g.setLineDash(avg.reference ? [6, 5] : []); g.beginPath();   // 後の線ほど細く(重なっても見える)
    pts.forEach((p, i) => { const x = px(p.bpm), y = H - 22 - Math.min(1.05, p.p / top) * (H - 30 - top0); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke(); g.setLineDash([]);
    const text = peakLabel(item.name, avg);
    if (!text) return;
    const x = px(avg.fast ? BR.hi * 60 : avg.rough);
    g.lineWidth = 1.5; g.setLineDash([3, 4]); g.beginPath(); g.moveTo(x, top0 - 4); g.lineTo(x, H - 22); g.stroke(); g.setLineDash([]);   // 山の位置の縦の印
    g.fillStyle = item.color; g.font = "bold 17px sans-serif"; g.fillText("▼ " + text, Math.max(2, Math.min(W - g.measureText("▼ " + text).width - 4, x - 7)), (labels.length + 1) * SPEC_LABEL - 4);
    labels.push(text);
  });
  state.specLabels[key] = labels;
}

function showCompare() {
  for (const [row, name] of [["now", "cNow"], ["avg", "cAvg"], ["sine", "cSine"]]) { setText(name + "Sh", compareShoulder(state.last, row)); setText(name + "ShProj", compareShoulderProj(state.last, row)); setText(name + "BridgeProj", compareBridgeProj(state.last, row)); setText(name + "Steady", compareSteady(state.last, row)); for (const kind of EXTRA_KINDS) setText(name + EXTRAS[kind].id, compareExtra(state.last, kind, row)); }
  for (const method of METHODS) for (const [row, name] of [["now", "cNow"], ["avg", "cAvg"], ["sine", "cSine"]]) setText(name + method.id, compareText(state.last, method.result, row));
}

// まとめの呼吸数(画面の一番上)。測った位置と方法の結果を、1つの数字にする(merge.mjs)
function showMerged() {
  const meas = state.measure, busy = meas ? "測定中" : state.prep ? "準備中" : "", m = busy ? null : state.last?.merge, number = !!m && m.rate !== null;
  const t = busy ? { main: busy, note: "" } : state.last ? mergeText(m) : { main: "—", note: "測定すると、ここに出ます" };
  setText("mergedRate", number ? m.rate.toFixed(m.fast ? 0 : 1) : t.main);
  setText("mergedUnit", number ? "回/分" + (m.fast ? "以上" : "") + (m.level === "ok" ? "" : "(参考)") : meas ? (meas.computing ? "計算中" : "残り " + (meas.remain ?? REC_SEC) + " 秒") : "");
  setText("mergedNote", t.note);
  const merged = $("merged");
  merged.className = number ? m.level + " beat" : "word";
  // 円: 測定中は経った時間。結果が出たら一周して、その回数の速さでふくらむ
  const done = meas ? (meas.computing ? 1 : (REC_SEC - (meas.remain ?? REC_SEC)) / REC_SEC) : number ? 1 : 0;
  $("ringProgress").style.strokeDashoffset = (RING * (1 - done)).toFixed(1);
  if (number) merged.style.setProperty("--beat", (60 / m.rate).toFixed(2) + "s");
  $("liveWave").hidden = !meas;
  $("mergedSpec").hidden = $("mergedLegend").hidden = !number;
  if (number) {
    drawMerged(m);
    setText("mergedBand", m.fast ? m.rate + "回/分より速い範囲" : "±" + MERGE.agreeBand + "回/分の幅");
  }
}

// 測定中の流れる波形。追っている点の上下の動きを、そのまま流す(回数の計算には使わない)
const RING = 578;                                       // 円のまわりの長さ(半径 92)
const LIVE = { sec: 10, half: 2, floor: 0.15 };          // 見せる秒数、ならす前後のコマ数、振れの下限(画素。小さいざらつきを大きく見せない)
function pushLive(m, t) {
  const from = { notch: m.boxes.notch, neck: m.boxes.neck, right: m.shoulders.right, left: m.shoulders.left, bridge: m.extras.bridge };
  m.liveFrom ||= Object.keys(from).find((k) => from[k]?.samples.length);   // 最初に決めた所を、最後まで使う
  const s = from[m.liveFrom]?.samples.at(-1), ys = s?.y.filter((_, i) => s.ok[i]);
  if (!ys?.length) return;
  m.live ||= [];
  m.live.push({ t: s.t, v: -ys.reduce((sum, v) => sum + v, 0) / ys.length });   // 画像の y は下向きなので、上を正にする
  while (m.live[0].t < t - LIVE.sec) m.live.shift();
  drawLive(m.live, t);
}
function drawLive(list, now) {
  const c = $("liveWave"), g = c.getContext("2d"), W = c.width, H = c.height, n = list.length;
  g.clearRect(0, 0, W, H);
  if (n < 3) return;
  // ゆっくりした傾き(直線)を除いて、少しならす
  const mt = list.reduce((s, p) => s + p.t, 0) / n, mv = list.reduce((s, p) => s + p.v, 0) / n;
  const slope = list.reduce((s, p) => s + (p.t - mt) * (p.v - mv), 0) / (list.reduce((s, p) => s + (p.t - mt) ** 2, 0) || 1);
  const flat = list.map((p) => p.v - mv - slope * (p.t - mt));
  const smooth = flat.map((_, i) => { const part = flat.slice(Math.max(0, i - LIVE.half), i + LIVE.half + 1); return part.reduce((s, v) => s + v, 0) / part.length; });
  const amp = Math.max(LIVE.floor, ...smooth.map(Math.abs));
  const points = list.map((p, i) => ({ x: W - 12 - ((now - p.t) / LIVE.sec) * (W - 12), y: H / 2 - (smooth[i] / amp) * (H / 2 - 10) }));
  const path = () => { g.beginPath(); points.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); };
  path(); g.lineTo(points[n - 1].x, H); g.lineTo(points[0].x, H); g.closePath(); g.fillStyle = "rgba(70, 214, 196, 0.14)"; g.fill();
  path(); g.strokeStyle = "#46d6c4"; g.lineWidth = 3.5; g.stroke();
  g.fillStyle = "#eef6f8"; g.beginPath(); g.arc(points[n - 1].x, points[n - 1].y, 6, 0, 2 * Math.PI); g.fill();
}

// まとめの回数の曲線。線 = 重みをつけて平均したスペクトル、帯 = 同じとみなす幅
function drawMerged(m) {
  const c = $("mergedSpec"), g = c.getContext("2d"), W = c.width, H = c.height, top0 = 30, base = H - 30;
  const hi = m.fast ? BR.top : BR.hi, from = 5, to = hi * 60 + 3, px = (bpm) => ((bpm - from) / (to - from)) * (W - 1), inRange = (f) => f >= BR.lo - 1e-9 && f <= hi + 1e-9;   // ふだんは 6〜40回、速い時は 6〜60回を描く
  // 平均の前と同じく、呼吸の速さの範囲の合計を 1 にそろえる
  const points = (sp) => { const total = sp.freqs.reduce((s, f, k) => s + (inRange(f) ? sp.power[k] : 0), 0) || 1; return sp.freqs.map((f, k) => ({ f, bpm: f * 60, p: sp.power[k] / total })).filter((p) => inRange(p.f)); };
  const main = points(m.spectrum), top = Math.max(...main.map((p) => p.p)) || 1;
  const line = (pts, color, width) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); pts.forEach((p, i) => { const x = px(p.bpm), y = base - Math.min(1.05, p.p / top) * (base - top0); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke(); };
  g.clearRect(0, 0, W, H);
  const band = m.fast ? [m.rate, to] : [m.rate - MERGE.agreeBand, m.rate + MERGE.agreeBand];
  g.fillStyle = "rgba(70, 214, 196, 0.2)"; g.fillRect(px(band[0]), top0, px(band[1]) - px(band[0]), base - top0);
  g.strokeStyle = "#24405a"; g.fillStyle = "#8fb0c4"; g.font = "20px sans-serif"; g.lineWidth = 1;
  for (let b = 10; b <= hi * 60; b += 10) { g.beginPath(); g.moveTo(px(b), top0); g.lineTo(px(b), base); g.stroke(); g.fillText(b + "回", px(b) - 16, H - 7); }
  g.beginPath(); main.forEach((p, i) => { const x = px(p.bpm), y = base - Math.min(1.05, p.p / top) * (base - top0); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
  g.lineTo(px(main.at(-1).bpm), base); g.lineTo(px(main[0].bpm), base); g.closePath(); g.fillStyle = "rgba(70, 214, 196, 0.14)"; g.fill();
  line(main, "#46d6c4", 4);
  const text = "▼ " + (m.fast ? m.rate + "回以上" : m.rate.toFixed(1) + "回/分");
  g.fillStyle = "#eef6f8"; g.font = "bold 22px sans-serif"; g.fillText(text, Math.max(2, Math.min(W - g.measureText(text).width - 4, px(m.fast ? m.peak : m.rate) - 8)), 22);
}

function showBreath() {
  showMerged();
  showCompare();
  for (const [key, id] of [["neck", "brNeck"], ["notch", "brNotch"]]) {
    const m = state.measure, t = m ? !m.boxes[key] ? { main: "—", note: "" } : { main: "測定中", note: "使う点 " + m.boxes[key].count + " 個" } : state.prep ? { main: "準備中", note: "" } : resultText(state.last?.[key]);
    setText(id, t.main); setText(id + "Note", t.note);
  }
  // カードの2つ目の値(縦の射影)。measured: その位置を測ったか
  const projCard = (measuring, measured, result) => (state.measure ? (measuring ? "測定中" : "—") : state.prep ? "準備中" : measured ? rateLabel(result) : "—");
  for (const [key, id] of [["neck", "brNeck"], ["notch", "brNotch"]]) setText(id + "Proj", projCard(!!state.measure?.boxes[key], !!state.last?.[key], state.last?.[key]?.proj));
  for (const [side, id] of [["right", "brRight"], ["left", "brLeft"]]) {
    const s = state.measure?.shoulders[side], measured = !!state.last && side in state.last.shoulders;
    setText(id, projCard(!!s, measured, state.last?.shoulders[side]));
    setText(id + "Proj", projCard(!!s, measured, state.last?.sideProj[side]));
    setText(id + "Note", s ? "追う列 " + s.count + " 列 / 帯 " + (s.proj?.total ?? 0) + " 本" : "");
  }
  for (const kind of EXTRA_KINDS) setText("br" + EXTRAS[kind].id + "Proj", projCard(!!state.measure?.extras[kind], !!state.last?.extras[kind], state.last?.bridgeProj));
  for (const kind of EXTRA_KINDS) {
    const n = state.measure?.extras[kind], id = "br" + EXTRAS[kind].id;
    const t = n ? { main: "測定中", note: n.usable ? "使う点 " + n.count + " 個" : extraResultText(n).note } : state.prep ? { main: "準備中", note: "" } : extraResultText(state.last?.extras[kind]);
    setText(id, t.main); setText(id + "Note", t.note);
  }
  $("measure").disabled = !canMeasure();
  const busy = !!(state.measure || state.prep);
  $("openPlaces").disabled = $("placeSet").disabled = busy;
  $("measure").hidden = busy; $("cancel").hidden = !busy;
  for (const id of ["slider", "wide"]) if (busy) $(id).disabled = true;
}

// 手ぶれの補正(試作)。補正なしの追跡はそのままにして、補正ありを、別に追う。boxOpt: 枠ごとの、追跡の設定
function startShake(shoulders, boxes, extras, boxOpt) {
  const boxUsable = (b) => b.usable || Object.keys(IMAGE_METHODS).some((kind) => b[kind].usable);
  if (!state.steady || !(Object.values(shoulders).some((s) => s.usable || s.proj?.usable) || Object.values(boxes).some(boxUsable) || Object.values(extras).some((n) => n.usable || n.proj?.usable))) return null;
  const vw = overlay.width, vh = overlay.height, size = smallSize(vw, vh);
  const tracker = createShake(grabSmall(size), size.w, size.h, state.person ? backgroundFilter(state.person, size.w, size.h) : () => false, vw / size.w);
  if (tracker.usable) {
    for (const [side, s] of Object.entries(shoulders)) if (s.usable) { const steady = createSteadyShoulder(shownBand(side), vw, vh, grab); if (steady.usable) s.steady = { tracker: steady, samples: [] }; }
    // 枠と鼻は、同じ方法を、動きを打ち消した切り出しに、もう一度かける。最初のコマは、動きがないので、そのまま
    for (const [key, b] of Object.entries(boxes)) if (boxUsable(b)) {
      const { opt, accept } = boxOpt[key], points = createTracker(grab(b.cut), b.cut.w, b.cut.h, opt);
      const images = Object.fromEntries(Object.entries(IMAGE_METHODS).map(([kind, method]) => [kind, method.make(b.cut.w, b.cut.h, accept)]));
      b.steady = { tracker: points, ...images, samples: [] };
    }
    for (const [kind, n] of Object.entries(extras)) if (n.usable) n.steady = { tracker: EXTRAS[kind].make(n.region, grab(n.cut)), samples: [] };
    for (const r of [...Object.values(shoulders), ...Object.values(extras)]) if (r.proj?.usable) r.steadyProj = createProjection(r.cut.w, r.cut.h, r.accept);
  }
  return { tracker, size, moves: [] };
}

// 1コマの背景の動きを求めて、補正ありの肩を追う
function stepShake(m, t) {
  const { tracker, size, moves } = m.shake, known = tracker.update(grabSmall(size)), mid = tracker.at(overlay.width / 2, overlay.height / 2);
  moves.push({ t, ...mid, known });
  // 顔のずれも、カメラの動きの分を除いて調べる
  const { neck, notch } = state.areas, shift = (b) => { const d = tracker.at(b.x + b.w / 2, b.y + b.h / 2); return { ...b, x: b.x + d.u, y: b.y + d.v }; };
  const away = !neck || !notch || boxesShift({ neck: shift(state.lock.fixed.neck), notch: shift(state.lock.fixed.notch) }, { neck, notch }) > LOCK.releaseK;
  for (const s of Object.values(m.shoulders)) if (s.steady) { const r = s.steady.tracker.update(tracker, known); s.steady.samples.push({ t, ...r, moved: r.moved || away, away }); }
  const pose = tracker.pose(), lost = away || !known;   // 動きが分からないコマは、除く
  for (const b of Object.values(m.boxes)) if (b.steady) {
    const gray = grabSteady(b.cut, pose), r = b.steady.tracker.update(gray);
    for (const kind of Object.keys(IMAGE_METHODS)) if (b[kind].usable) b.steady[kind].add(t, gray, lost);
    if (b.usable) b.steady.samples.push({ t, x: r.x, y: r.y, ok: r.ok, moved: r.moved || lost, away, jumped: r.jumped, mostlyLost: r.mostlyLost });
  }
  for (const n of Object.values(m.extras)) if (n.steady) { const r = n.steady.tracker.update(grabSteady(n.cut, pose)); n.steady.samples.push({ t, ...r, moved: r.moved || lost, away }); }
  for (const r of [...Object.values(m.shoulders), ...Object.values(m.extras)]) if (r.steadyProj) r.steadyProj.add(t, grabSteady(r.cut, pose), lost);
}

// 固定した2つの枠で、襟の線より上の点を選んで、測り始める
function startMeasure() {
  if (!canMeasure()) return;
  const line = state.collar?.points.map((p) => ({ ...p })) || null, used = activeKeys(), warning = used.length ? lineWarning(line, state.collar?.sure) : "";
  const boxes = {}, boxOpt = {};
  for (const key of used) {
    const box = toBox(shown(key), overlay.width, overlay.height), cut = inflate(box, POINTS.margin, overlay.width, overlay.height);
    const opt = { ...POINTS, ...MEASURE, minScore: state.minScore, accept: pointFilter(box, cut, line) };
    const tracker = createTracker(grab(cut), cut.w, cut.h, opt);
    const images = Object.fromEntries(Object.entries(IMAGE_METHODS).map(([kind, method]) => [kind, method.make(cut.w, cut.h, pointFilter(box, cut, line))]));
    boxOpt[key] = { opt, accept: pointFilter(box, cut, line) };
    boxes[key] = { box, cut, tracker, ...images, count: tracker.count, usable: tracker.count >= MEASURE.minPoints, samples: [] };
    state.sels[key] = { box, cut, tracker, area: { ...shown(key) }, at: performance.now(), points: tracker.positions() };
  }
  for (const key of used) {
    drawWave(key, null); showWaveNote(key, waveText(boxes[key].count));
    for (const [kind, method] of Object.entries(IMAGE_METHODS)) { drawWave(key, null, kind); showWaveNote(key, method.text(boxes[key][kind].total, null), kind); }
  }
  // 肩の領域(固定した帯)の、境目の上下の動きも追う
  const shoulders = Object.fromEntries(usedSides(state.use).map((side) => {
    const band = shownBand(side), cut = bandBox(band, overlay.width, overlay.height);
    const tracker = cut ? createShoulderTracker(band, cut, grab(cut)) : null;
    const accept = cut ? bandFilter(band, cut) : null, proj = cut ? createProjection(cut.w, cut.h, accept) : null;
    return [side, { cut, tracker, count: tracker?.count || 0, usable: !!tracker?.usable, samples: [], accept, proj }];
  }));
  for (const [side, s] of Object.entries(shoulders)) { showShoulder(side, s.count); showProj(side, s.proj?.total ?? 0); }
  // オプションの方法は、オンのものだけ追う
  const extras = Object.fromEntries(EXTRA_KINDS.filter(extraOn).map((kind) => [kind, startExtra(kind)]));
  const shake = startShake(shoulders, boxes, extras, boxOpt);
  for (const kind of EXTRA_KINDS) { showExtra(kind, extras[kind]); showProj(kind, extras[kind] ? extras[kind].proj?.total ?? 0 : null); }
  if (!Object.values(extras).some((n) => n.usable || n.proj?.usable) && !used.some((k) => boxes[k].usable || Object.keys(IMAGE_METHODS).some((kind) => boxes[k][kind].usable)) && !Object.values(shoulders).some((s) => s.usable || s.proj?.usable)) {
    setText("measureNote", used.length ? "襟の線より上の点が少なくて、測れません(" + used.map((k) => FRAMES[k].label + " " + boxes[k].count + " 個").join("、") + ")。つまみを右へ動かすか、光を当ててください" : "選んだ位置に、追える模様や肩の線が足りなくて、測れません。光を当てるか、ほかの位置も選んでください");
    state.sels = {}; return;
  }
  const warnings = [warning, shake && !shake.tracker.usable ? shakeText(shake.tracker) : ""].filter(Boolean).join("。");
  state.measure = { boxes, shoulders, extras, shake, t0: null, shownAt: 0, turn: 0, warning: warnings, lastFrame: performance.now() };
  state.last = null;
  for (const key of Object.keys(SPEC_GRAPHS)) drawSpectrum(key);
  setText("shakeNote", shake ? shakeText(shake.tracker) : "");
  setText("measureNote", warnings);
  showTop();
}

function endMeasure() {
  state.measure = null; state.sels = {};
  state.lock = state.lock.locked ? { ...state.lock, awaySince: null } : state.lock;
  enableControls();
  showBreath();
}

function cancelMeasure(message) {
  if (state.prep) { state.prep = null; enableControls(); setText("measureNote", message); showBreath(); return; }
  if (!state.measure) return;
  endMeasure(); setText("measureNote", message);
  for (const key of KEYS) for (const kind of KINDS) showWaveNote(key, "測定を中止しました(波形がある時は、途中までのものです)", kind);
  for (const side of Object.keys(SIDES)) setText(SH_ID[side] + "Note", "測定を中止しました");
  for (const id of Object.values(PROJ_ID)) setText(id + "Note", "測定を中止しました");
  for (const kind of EXTRA_KINDS) setText("wave" + EXTRAS[kind].id + "Note", "測定を中止しました(波形がある時は、途中までのものです)");
}

// 測定中の1コマ。枠は固定したまま。大きく動いた時や顔が見えない時は、印を付けて、計算から除く
function measureFrame(now) {
  const m = state.measure;
  if (m.t0 === null) m.t0 = now;
  m.lastFrame = performance.now();
  if (m.computing) return;   // 終わりの計算中は、新しいコマを使わない
  const t = (now - m.t0) / 1000;
  const { neck, notch } = state.areas;
  const shift = !neck || !notch ? null : boxesShift(state.lock.fixed, { neck, notch }), away = shift === null || shift > LOCK.releaseK;
  for (const key of Object.keys(m.boxes)) {
    const b = m.boxes[key], gray = grab(b.cut), r = b.tracker.update(gray);
    for (const kind of Object.keys(IMAGE_METHODS)) if (b[kind].usable) b[kind].add(t, gray, away);
    if (b.usable) b.samples.push({ t, x: r.x, y: r.y, ok: r.ok, moved: r.moved || away, away, jumped: r.jumped, mostlyLost: r.mostlyLost, step: r.step, lostShare: r.lostShare, shift });
    state.sels[key].points = b.tracker.positions();
  }
  if (m.shake?.tracker.usable) stepShake(m, t);
  for (const s of Object.values(m.shoulders)) {
    if (!s.usable && !s.proj?.usable) continue;
    const gray = grab(s.cut);
    if (s.proj?.usable) s.proj.add(t, gray, away);
    if (!s.usable) continue;
    const r = s.tracker.update(gray);
    s.samples.push({ t, y: r.y, ok: r.ok, moved: r.moved || away, away, jumped: r.jumped, mostlyLost: r.mostlyLost, step: r.step, lostShare: r.lostShare, shift });
  }
  for (const n of Object.values(m.extras)) {
    if (!n.usable && !n.proj?.usable) continue;
    const gray = grab(n.cut);
    if (n.proj?.usable) n.proj.add(t, gray, away);
    if (!n.usable) continue;
    const r = n.tracker.update(gray);
    n.samples.push({ t, ...r, moved: r.moved || away, away, shift });
  }
  pushLive(m, t);
  if (t >= REC_SEC) { m.computing = true; m.remain = 0; finishMeasure(m); return; }
  // 途中の波形は、点の動きと、オンにしたオプションの方法だけ。1秒ごとに、順番に計算する(ほかの方法は重いので、終わりに1回だけ)
  // 途中の波形は「計算結果」の欄にしか出ないので、隠れている間は計算しない(毎秒の引っかかりをなくす)
  if (!state.hideDetails && t >= MEASURE.liveAfter && now - m.shownAt >= 1000) {
    m.shownAt = now;
    const turns = [...Object.keys(m.boxes), ...Object.keys(m.extras)], key = turns[m.turn++ % (turns.length || 1)], b = m.boxes[key];
    if (m.extras[key]) { const n = m.extras[key]; if (n.usable) showExtra(key, n, analyzeExtra(n, false)); }
    else if (b?.usable) { const r = analyze(b.samples); drawWave(key, r); showWaveNote(key, waveText(b.count, r)); }
  }
  m.remain = Math.ceil(REC_SEC - t); m.away = away;
}

// 終わりの計算。1つずつ計算して、そのたびに画面を描き直す。途中で中止されたら、やめる
async function finishMeasure(m) {
  const used = Object.keys(m.boxes), sides = Object.keys(m.shoulders), steps = [...used.flatMap((key) => KINDS.map((kind) => [key, kind])), ...sides.map((side) => [side, "shoulder"]), ...Object.keys(m.extras).map((name) => [name, "extra"])], done = { keys: used, sides, shoulders: {}, steady: {}, shake: null, fix: m.shake?.tracker.usable ? { extras: {} } : null, extras: {}, sideProj: {}, bridgeProj: null };
  for (const key of used) { done[key] = { count: m.boxes[key].count, frames: m.boxes[key].samples.length, result: null, pyr: null, phase: null, proj: null }; if (done.fix) done.fix[key] = {}; }
  // 重い計算の間に、画面を描き直す。途中で中止されたら false
  const pause = async () => { await new Promise((resolve) => setTimeout(resolve, 30)); return state.measure === m; };
  for (let i = 0; i < steps.length; i++) {
    setText("measureNote", "計算しています(" + (i + 1) + " / " + steps.length + ")。少し画面が止まることがあります");
    await new Promise((resolve) => setTimeout(resolve, 30));
    if (state.measure !== m) return;
    const [key, kind] = steps[i], b = m.boxes[key];
    if (kind === "extra") {
      const n = m.extras[key], r = n.usable ? analyzeExtra(n, true) : null;
      done.extras[key] = { kind: key, found: n.found, count: n.count, refs: n.refs, usable: n.usable, result: r, nod: key === "bridge" ? analyzeNod(n) : null };
      const fixed = n.steady ? analyzeExtra({ kind: key, samples: n.steady.samples }, true) : null;
      if (fixed) done.fix.extras[key] = fixed;
      showExtra(key, n, r, fixed);
      done.bridgeProj = n.proj?.usable ? n.proj.result() : null;
      const fixedProj = n.steadyProj ? n.steadyProj.result() : null;
      if (fixedProj) done.fix.extras.bridgeProj = fixedProj;
      showProj(key, n.proj?.total ?? 0, done.bridgeProj, fixedProj);
    } else if (kind === "shoulder") {
      const s = m.shoulders[key], r = (done.shoulders[key] = s.usable ? analyze(s.samples, { ...BR, keys: ["y"], average: true }) : null);
      done.steady[key] = s.steady ? analyze(s.steady.samples, { ...BR, keys: ["y"], average: true }) : null;
      showShoulder(key, s.count, r, done.steady[key]);
      done.sideProj[key] = s.proj?.usable ? s.proj.result() : null;
      const fixedProj = s.steadyProj ? s.steadyProj.result() : null;
      if (fixedProj) done.fix.extras[key + "Proj"] = fixedProj;
      showProj(key, s.proj?.total ?? 0, done.sideProj[key], fixedProj);
    } else if (kind === "wave") {
      const r = (done[key].result = b.usable ? analyze(b.samples, { ...BR, average: true }) : null);
      if (b.steady && b.usable && !(await pause())) return;
      const fixed = b.steady && b.usable ? analyze(b.steady.samples, { ...BR, average: true }) : null;
      if (fixed) done.fix[key].result = fixed;
      drawWave(key, r, "wave", fixed); showWaveNote(key, waveText(b.count, r));
    } else {
      const r = (done[key][kind] = b[kind].usable ? b[kind].result() : null);
      if (b.steady && b[kind].usable && !(await pause())) return;
      const fixed = b.steady && b[kind].usable ? b.steady[kind].result() : null;
      if (fixed) done.fix[key][kind] = fixed;
      drawWave(key, r, kind, fixed); showWaveNote(key, IMAGE_METHODS[kind].text(b[kind].total, r), kind);
    }
  }
  if (m.shake) { const { count, usable } = m.shake.tracker; done.shake = { count, usable, ...(usable ? shakeSummary(m.shake.moves) : {}) }; setText("shakeNote", shakeText(done.shake, usable ? [...sameAsShake(done), ...fixedSameAsShake(done)] : [])); }
  done.merge = mergeRates(collectItems(done));
  state.last = done; endMeasure();
  for (const key of Object.keys(SPEC_GRAPHS)) drawSpectrum(key);
  setText("measureNote", "測定が終わりました" + (m.warning ? "。注意: " + m.warning : ""));
  render();
  $("merged").scrollIntoView({ block: "nearest" });   // 一番上の欄が画面の外にある時(スマホ)は、そこまで動かす
}

function schedule() { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame); else requestAnimationFrame(onFrame); }

// ---- 映像を、画面の板に描く ----
//   <video> の絵が小さく出る不具合(スマホ)の対策: 映像を、ガイドと同じ大きさの板(#view)に、こちらで描いて見せる。
//   顔の検出・点の追跡・波形は、これまで通り、<video> から行う。描くのは、カメラの新しいコマごと(止めている間は、描かない)。
let viewArmed = false, viewAt = 0;
function drawView() {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!VIEW_CANVAS || !vw || !vh || video.readyState < 2) return;
  if (view.width !== vw || view.height !== vh) { view.width = vw; view.height = vh; }
  vctx.drawImage(video, 0, 0, vw, vh);
  viewAt = performance.now();
  window.__viewDraws = (window.__viewDraws || 0) + 1;   // 試験・確認用: 描いた回数
}
function armView() {
  if (!VIEW_CANVAS || viewArmed) return;
  viewArmed = true;
  const next = () => { viewArmed = false; drawView(); armView(); };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(next); else requestAnimationFrame(next);
}
function viewWatch() {   // 新しいコマの知らせが止まっても、板が止まらないように見張る(止めている間は、描かない)
  requestAnimationFrame(viewWatch);
  if (!VIEW_CANVAS) return;
  armView();
  if (!video.paused && performance.now() - viewAt > 300) drawView();
}
viewWatch();

function onFrame(now) {
  schedule();
  if (video.readyState < 2 || !ensureSize()) return;
  if (state.model && now - state.detectAt >= DETECT_MS) detect(now);
  if (state.prep && performance.now() >= state.prep.end) endPrepare();
  if (state.measure) {
    measureFrame(now);   // 測定中は、襟の線も、肩の線も、計算しない(測定の直前の線のまま)
    render();
    return;
  }
  updateLock(now);
  for (const key of activeKeys()) {
    const area = shown(key), sel = state.sels[key];
    // 固定中は、固定した時に選んだ点を、追い続ける(選び直さない)
    if (!area) delete state.sels[key];
    else if (!sel || (!state.lock.locked && (now - sel.at >= RESELECT_MS || areaMoved(sel.area, area)))) select(key, now);
    else { sel.tracker.update(grab(sel.cut)); sel.points = sel.tracker.positions(); }
  }
  if (now - state.collarAt >= COLLAR_MS && activeKeys().length) updateCollar(now);
  if (now - state.poseAt >= POSE_MS) updatePose(now);   // 肩の線より先に(目安に使う)
  if (now - state.shoulderAt >= SHOULDER_MS) updateShoulders(now);
  render();
}

// いまの映像(止めている時は、止まったコマ)で、すべての枠の点を選び直す
function reselectAll() {
  if (video.readyState < 2) return;
  for (const key of activeKeys()) if (shown(key)) select(key, performance.now());
}

// 位置ごとの結果(呼吸数のカード)。最初は隠す
$("cardsButton").addEventListener("click", () => {
  const show = $("breath").hidden;
  $("breath").hidden = !show;
  $("cardsButton").textContent = show ? "位置ごとの結果を隠す" : "位置ごとの結果を見る";
  $("cardsButton").setAttribute("aria-pressed", String(show));
});
$("details").addEventListener("click", () => {
  state.hideDetails = !state.hideDetails;
  document.body.classList.toggle("details-off", state.hideDetails);
  $("details").textContent = state.hideDetails ? "計算結果を見る" : "計算結果を隠す";
  $("details").setAttribute("aria-pressed", String(state.hideDetails));
  render();
});
const showThreshold = () => { $("threshold").textContent = "強さの下限: " + state.minScore.toFixed(2) + "(最初は " + DEFAULT_MIN_SCORE.toFixed(2) + ")"; };
$("slider").addEventListener("input", () => { state.minScore = minScoreFromSlider(Number($("slider").value)); showThreshold(); reselectAll(); render(); });
$("wide").addEventListener("change", () => {
  state.wide = $("wide").checked; state.areas = {}; state.sels = {}; state.lock = newLock(); state.collar = null; state.shoulders = null; state.pose = null; state.bands = {};
  if (state.face) { placeAreas(false); reselectAll(); }
  render();
});

// ---- 測る位置を選ぶ別窓 ----
// 選ばない位置は、追跡も計算もせず、その欄を隠す。選び方だけを、このブラウザーに覚える(映像や結果は、覚えない)
const PLACES_KEY = "breath.places2", placeId = (key) => "use" + key[0].toUpperCase() + key.slice(1);
function setPlaces(use, save = true) {
  state.use = { ...use };
  for (const p of PLACES) $(placeId(p.key)).checked = use[p.key];
  for (const [name, off] of Object.entries(hiddenParts(use))) document.body.classList.toggle(name, off);
  setText("placesNow", placesText(use));
  // 使う枠が変わるので、固定と点は、やり直す
  state.sels = {}; state.lock = newLock(); state.collar = null; state.shoulders = null; state.pose = null; state.bands = {};
  if (save) try { localStorage.setItem(PLACES_KEY, JSON.stringify(use)); } catch {}
}
for (const group of new Set(PLACES.map((p) => p.group))) {
  const box = document.createElement("div"), head = document.createElement("p");
  box.className = "placeGroup"; head.className = "head"; head.textContent = group; box.append(head);
  for (const p of PLACES.filter((q) => q.group === group)) {
    const label = document.createElement("label"), input = document.createElement("input");
    label.className = "check"; input.type = "checkbox"; input.id = placeId(p.key);
    input.addEventListener("change", () => { setPlaces({ ...state.use, [p.key]: input.checked }); render(); });
    label.append(input, p.name); box.append(label);
  }
  $("placeSet").append(box);
}
$("openPlaces").addEventListener("click", () => $("places").showModal());
$("closePlaces").addEventListener("click", () => $("places").close());
$("resetPlaces").addEventListener("click", () => { setPlaces(defaultPlaces()); setSteady(TOUCH); render(); });
// 手ぶれの補正は、計算が増えるので、最初はスマホだけオン。選んだ状態は覚えない
function setSteady(on) { state.steady = on; $("useSteady").checked = on; document.body.classList.toggle("shake-off", !on); }
$("useSteady").addEventListener("change", () => setSteady($("useSteady").checked));
setSteady(TOUCH);
$("places").addEventListener("click", (e) => { if (e.target === $("places")) $("places").close(); });   // 窓の外を押しても、閉じる

const extraNow = (kind) => { const n = state.measure?.extras[kind]; return n ? { count: n.count, refs: n.refs, samples: n.samples.length } : null; };
const extraLast = (kind) => { const n = state.last?.extras[kind], r = n?.result; return n ? { count: n.count, refs: n.refs, ok: r?.ok ?? false, bpm: r?.bpm ?? null, rough: r?.rough ?? null, reason: r?.reason ?? null, avgOk: r?.avg?.ok ?? false, amp: r?.quality.amp ?? null } : null; };

window.__breath2 = () => ({
  model: !!state.model, wide: state.wide, minScore: state.minScore, locked: state.lock.locked,
  measuring: !!state.measure, collarAt: state.collarAt, hideDetails: state.hideDetails,
  preparing: !!state.prep,
  merge: state.last?.merge && { rate: state.last.merge.rate, level: state.last.merge.level, used: state.last.merge.used, agree: state.last.merge.agree },
  poseReady: !!state.poseFind, poseAt: state.poseAt, pose: state.pose && state.pose.map((p) => ({ ...p })),
  segReady: !!state.segment, shoulderAt: state.shoulderAt, bands: JSON.parse(JSON.stringify(shownBands())), shoulders: state.shoulders && JSON.parse(JSON.stringify(state.shoulders)),
  measure: state.measure && Object.fromEntries(Object.keys(state.measure.boxes).map((k) => [k, { count: state.measure.boxes[k].count, samples: state.measure.boxes[k].samples.length }])),
  use: { ...state.use }, measuringShoulders: state.measure && Object.keys(state.measure.shoulders), lastProj: state.last && Object.fromEntries([["right", state.last.sideProj.right], ["left", state.last.sideProj.left], ["bridge", state.last.bridgeProj]].map(([k, r]) => [k, r ? { ok: r.ok, rough: r.rough } : null])),
  useBridge: state.use.bridge, bridge: extraNow("bridge"), lastBridge: extraLast("bridge"),
  specLabels: JSON.parse(JSON.stringify(state.specLabels)),
  lastFix: state.last?.fix && Object.fromEntries(Object.entries(state.last.fix).map(([key, group]) => [key, Object.fromEntries(Object.entries(group).map(([kind, r]) => [kind, r.rough]))])),
  lastRaw: state.last && Object.fromEntries(state.last.keys.map((k) => [k, { frames: state.last[k].frames, result: state.last[k].result?.rough ?? null, proj: state.last[k].proj?.rough ?? null }])),
  steady: state.steady, shaking: state.measure?.shake ? { count: state.measure.shake.tracker.count, usable: state.measure.shake.tracker.usable, frames: state.measure.shake.moves.length } : null, lastShake: state.last?.shake ?? null, lastSteady: state.last && Object.fromEntries(Object.entries(state.last.steady).map(([side, r]) => [side, r && { ok: r.ok, rough: r.rough, reason: r.reason, frames: state.last.shake.frames }])),
  lastShoulders: state.last && Object.fromEntries(Object.entries(state.last.shoulders).map(([side, r]) => [side, r && { ok: r.ok, bpm: r.bpm, rough: r.rough, reason: r.reason, tracked: r.quality.tracked }])),
  last: state.last && Object.fromEntries(state.last.keys.map((k) => { const r = state.last[k].result, p = state.last[k].proj, avg = (x) => x?.avg && { ok: x.avg.ok, bpm: x.avg.bpm, reason: x.avg.reason }; return [k, { count: state.last[k].count, ok: r?.ok ?? false, bpm: r?.bpm ?? null, reason: r?.reason ?? null, rough: r?.rough ?? null, sine: r?.sine?.rough ?? null, moved: r?.quality.moved ?? null, avg: avg(r), proj: p && { ok: p.ok, bpm: p.bpm, reason: p.reason }, projAvg: avg(p) }]; })),
  collar: state.collar && state.collar.points.map((p) => ({ ...p })),
  collarInfo: state.collar && { mode: state.collar.mode, sure: state.collar.sure, why: [...state.collar.why], above: state.collar.above, below: state.collar.below },
  regions: Object.fromEntries(activeKeys().filter((k) => shown(k)).map((k) => {
    const s = state.sels[k];
    return [k, { area: { ...shown(k) }, skin: skinShare(k), selectedAt: s ? s.at : null, box: s ? { ...s.box } : null, points: s ? videoPoints(s) : null, counts: s ? countPoints(s.points) : null }];
  })),
});
$("measure").addEventListener("click", (e) => { e.currentTarget.blur(); startPrepare(); render(); });
$("cancel").addEventListener("click", () => { cancelMeasure("中止しました"); render(); });
document.addEventListener("visibilitychange", () => { if (document.hidden) cancelMeasure("画面が隠れたので、中止しました"); });
setInterval(() => { if ((state.measure && performance.now() - state.measure.lastFrame > 3000) || (state.prep && performance.now() > state.prep.end + 3000)) cancelMeasure("映像が止まったので、中止しました"); }, 500);
$("measure").textContent = "測定開始(" + REC_SEC + "秒)";
clearWaves();
showCompare();
$("slider").value = String(sliderFromMinScore(DEFAULT_MIN_SCORE));
$("wide").checked = false;
let savedPlaces = null;
try { savedPlaces = localStorage.getItem(PLACES_KEY); } catch {}   // 保存が使えない時は、最初の設定
setPlaces(readPlaces(savedPlaces), false);
showThreshold();
// 見比べのリンクは、スマホか、?camera= を付けた時だけ出す
if (WIDE_CAMERA || PARAMS.has("camera")) {
  $("cameraSwap").hidden = false;
  $("cameraSwap").href = WIDE_CAMERA ? "?camera=old" : "?camera=wide";
  $("cameraSwap").textContent = WIDE_CAMERA ? "前の映し方(16:9)と見比べる" : "広い映し方(4:3)に戻す";
}
$("version").textContent = "版: " + VERSION;
showStatus();
schedule();
startCamera();
loadModel().then(loadSegmenter).then(loadPose);
