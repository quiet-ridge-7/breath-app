// camera.mjs — カメラへの頼み方(映像の形とズーム)と、その結果の文。画面を使わない。
//   スマホの内側カメラは、もとが 4:3 で、16:9 はその一部を切った映像のことが多い。広く映すため、スマホでは 4:3 と最小のズームを頼む。
//   PC のカメラは、もとが 16:9 のことが多く、4:3 にすると狭くなる恐れがあるので、今までどおり。
export const OLD_VIDEO = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
// resizeMode "none": ブラウザーが 16:9 の映像を切って 4:3 にするのを避ける(それでは広くならない)
export const WIDE_VIDEO = { facingMode: { ideal: "user" }, width: { ideal: 1280 }, height: { ideal: 960 }, aspectRatio: { ideal: 4 / 3 }, resizeMode: { ideal: "none" }, frameRate: { ideal: 30 } };

// 広く映すか。param: アドレスの ?camera=(wide / old。見比べと試験用)。touch: 指で使う機械(スマホ、タブレット)か
export const useWide = (param, touch) => (param === "wide" ? true : param === "old" ? false : !!touch);

const zoomOf = (track) => {
  let range = null, now = null;
  try { range = track.getCapabilities?.().zoom ?? null; now = track.getSettings?.().zoom ?? null; } catch {}
  return range && Number.isFinite(range.min) && Number.isFinite(range.max) ? { min: range.min, max: range.max, now: Number.isFinite(now) ? now : null } : null;
};

// ズームを、いちばん小さくする。返り値: { min, max, now }。ズームを変えられないカメラは null
export async function widestZoom(track, base = WIDE_VIDEO) {
  const z = zoomOf(track);
  if (!z || (z.now !== null && z.now <= z.min)) return z;
  const advanced = [{ zoom: z.min }];
  // 映像の形の頼みも一緒に渡す(ズームだけを渡すと、形の頼みが消えるブラウザーがあり得る)。一緒に渡せない時は、ズームだけ
  for (const c of [{ ...base, advanced }, { advanced }]) {
    try { await track.applyConstraints(c); } catch { continue; }
    const after = zoomOf(track);
    if (after?.now != null && after.now <= after.min) return after;
  }
  return zoomOf(track);
}

// 映像の形の名前。縦でも横でも、同じ名前
export function shapeName(w, h) {
  const r = Math.max(w, h) / Math.min(w, h);
  return Math.abs(r - 4 / 3) < 0.02 ? "4:3" : Math.abs(r - 16 / 9) < 0.02 ? "16:9" : "長い辺が短い辺の " + r.toFixed(2) + " 倍";
}

const num = (v) => String(Math.round(v * 100) / 100);
// zoom: undefined = まだ調べていない、null = 変えられない
export function cameraText(w, h, wide, zoom) {
  if (!w || !h) return "";
  const shape = shapeName(w, h);
  const size = "映像: " + w + " × " + h + "(" + shape + (wide && shape !== "4:3" ? "。4:3 にはなりませんでした" : "") + ")";
  if (zoom === undefined) return size;
  if (!zoom) return size + " / ズーム: このカメラでは変えられません";
  return size + " / ズーム: 今 " + (zoom.now === null ? "不明" : num(zoom.now)) + "(範囲 " + num(zoom.min) + "〜" + num(zoom.max) + ")";
}
