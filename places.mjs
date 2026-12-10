// places.mjs — 測る位置の一覧と、選んだ位置の扱い。画面を使わない。
export const PLACES = [      // on: 最初の設定。group: 別窓の中の見出し
  { key: "neck", name: "首", group: "首と胸", on: true },
  { key: "notch", name: "胸骨上窩", group: "首と胸", on: true },
  { key: "shRight", name: "右肩", group: "肩", on: true },
  { key: "shLeft", name: "左肩", group: "肩", on: true },
  { key: "top", name: "額", group: "顔の4点", on: false },
  { key: "chin", name: "あご", group: "顔の4点", on: false },
  { key: "faceRight", name: "顔の右端", group: "顔の4点", on: false },
  { key: "faceLeft", name: "顔の左端", group: "顔の4点", on: false },
  { key: "bridge", name: "鼻すじ〜鼻先", group: "鼻", on: false },
  { key: "nose", name: "鼻翼(小鼻)", group: "鼻", on: false },
];
export const SHOULDER_PLACE = { right: "shRight", left: "shLeft" };
export const SPOT_PLACE = { top: "top", chin: "chin", right: "faceRight", left: "faceLeft" };
export const defaultPlaces = () => Object.fromEntries(PLACES.map((p) => [p.key, p.on]));

// 保存した文字を読む。読めない時や、知らない項目は、最初の設定にする
export function readPlaces(text) {
  const use = defaultPlaces();
  try { const saved = JSON.parse(text); for (const p of PLACES) if (typeof saved?.[p.key] === "boolean") use[p.key] = saved[p.key]; } catch {}
  return use;
}

export const usedSpots = (use) => Object.keys(SPOT_PLACE).filter((k) => use[SPOT_PLACE[k]]);
export const usedSides = (use) => Object.keys(SHOULDER_PLACE).filter((k) => use[SHOULDER_PLACE[k]]);
export const usesBody = (use) => use.neck || use.notch || use.shRight || use.shLeft;   // 首から下を使うか
export const anyPlace = (use) => PLACES.some((p) => use[p.key]);
export const placesText = (use) => "測る位置: " + (PLACES.filter((p) => use[p.key]).map((p) => p.name).join("、") || "なし(1つ以上選んでください)");

// 画面の欄を隠す印(body のクラス)。true = 隠す
export const hiddenParts = (use) => ({
  "neck-off": !use.neck, "notch-off": !use.notch, "box-off": !use.neck && !use.notch,
  "shright-off": !use.shRight, "shleft-off": !use.shLeft, "shoulder-off": !use.shRight && !use.shLeft,
  "four-off": !usedSpots(use).length, "bridge-off": !use.bridge, "nose-off": !use.nose,
});
