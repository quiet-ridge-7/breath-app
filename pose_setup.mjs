// pose_setup.mjs — MediaPipe の「姿勢の部品」(Pose Landmarker)の準備(映像用)。
// 返り値は (video, now) => 33個の点の配列 | null。点は { x, y(0〜1), visibility(0〜1) }。
import { PoseLandmarker, FilesetResolver } from "./lib/mediapipe/vision_bundle.mjs";

const WASM_DIR = "./lib/mediapipe/wasm";
const MODEL_PATH = "./models/pose_landmarker/pose_landmarker_lite.task";

export async function createPose() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_DIR);
  const response = await fetch(MODEL_PATH);
  if (!response.ok) throw new Error("モデルが読めません(" + response.status + ")");
  const landmarker = await PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetBuffer: new Uint8Array(await response.arrayBuffer()) },
    runningMode: "VIDEO",
    numPoses: 1,
  });
  return (video, now) => landmarker.detectForVideo(video, now).landmarks?.[0] || null;
}
