// test_face.mjs — 試験用の、作り物の顔の点(本物の顔は使わない)
// cx, top: 額の点の位置(画素)  h: 顔の高さ  w: 顔の幅  roll: 傾き(度。正で、あごが画面の左へ)
export function makeFace({ frame, cx = frame.w / 2, top = frame.h * 0.12, h = frame.h * 0.33, w = h * 0.75, roll = 0 }) {
  const a = (roll * Math.PI) / 180, ux = -Math.sin(a), uy = Math.cos(a);
  const at = (down, side) => ({ x: (cx + ux * down + uy * side) / frame.w, y: (top + uy * down - ux * side) / frame.h, z: 0 });
  const lm = Array.from({ length: 478 }, () => at(h / 2, 0));
  lm[10] = at(0, 0); lm[152] = at(h, 0); lm[234] = at(h / 2, -w / 2); lm[454] = at(h / 2, w / 2);
  lm[151] = at(h * 0.1, 0); lm[50] = at(h * 0.6, -w * 0.28); lm[280] = at(h * 0.6, w * 0.28);   // 額と頬(肌の色の見本を取る所)
  return lm;
}
