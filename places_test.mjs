// places_test.mjs — 測る位置の選び方の試験。  実行: node places_test.mjs
import { PLACES, defaultPlaces, readPlaces, usedSpots, usedSides, usesBody, anyPlace, placesText, hiddenParts } from "./places.mjs";
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const d = defaultPlaces(), none = Object.fromEntries(PLACES.map((p) => [p.key, false]));
check("L1 最初は、首、胸骨上窩、右肩、左肩", placesText(d) === "測る位置: 首、胸骨上窩、右肩、左肩", placesText(d));
check("L2 壊れた保存や、知らない項目は、最初の設定にする", [null, "", "{", "3", "null", '{"neck":"x","zzz":true}'].every((t) => JSON.stringify(readPlaces(t)) === JSON.stringify(d)));
check("L3 保存した設定を、読み戻す", JSON.stringify(readPlaces(JSON.stringify({ ...none, chin: true }))) === JSON.stringify({ ...none, chin: true }));
const one = { ...none, chin: true, faceLeft: true, shLeft: true };
check("L4 選んだ顔の点と、肩", usedSpots(one).join() === "chin,left" && usedSides(one).join() === "left" && usesBody(one) && !usesBody({ ...none, top: true }));
check("L5 1つもない時", !anyPlace(none) && /なし/.test(placesText(none)) && anyPlace(one));
const h = hiddenParts(one);
check("L6 選ばない位置の欄だけを隠す", h["neck-off"] && h["box-off"] && h["shright-off"] && !h["shleft-off"] && !h["shoulder-off"] && !h["four-off"] && h["nose-off"], JSON.stringify(h));
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
