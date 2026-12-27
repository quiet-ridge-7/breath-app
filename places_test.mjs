// places_test.mjs — 測る位置の選び方の試験。  実行: node places_test.mjs
import { PLACES, defaultPlaces, readPlaces, usedSides, usesBody, anyPlace, placesText, hiddenParts } from "./places.mjs";
const failures = [];
const check = (name, cond, detail = "") => { console.log((cond ? "OK " : "NG ") + name + (cond ? "" : "  <- " + detail)); if (!cond) failures.push(name); };
const d = defaultPlaces(), none = Object.fromEntries(PLACES.map((p) => [p.key, false]));
check("L1 最初は、首、胸骨上窩、右肩、左肩、鼻すじの5か所。鼻翼はない", placesText(d) === "測る位置: 首、胸骨上窩、右肩、左肩、鼻すじ〜鼻先" && PLACES.length === 5 && !("nose" in d), placesText(d));
check("L2 壊れた保存や、知らない項目は、最初の設定にする", [null, "", "{", "3", "null", '{"neck":"x","zzz":true}'].every((t) => JSON.stringify(readPlaces(t)) === JSON.stringify(d)));
check("L3 保存した設定を、読み戻す", JSON.stringify(readPlaces(JSON.stringify({ ...none, bridge: true }))) === JSON.stringify({ ...none, bridge: true }));
const one = { ...none, bridge: true, shLeft: true };
check("L4 選んだ肩", usedSides(one).join() === "left" && usesBody(one) && !usesBody({ ...none, bridge: true }));
check("L5 1つもない時", !anyPlace(none) && /なし/.test(placesText(none)) && anyPlace(one));
const h = hiddenParts(one);
check("L6 選ばない位置の欄だけを隠す", h["neck-off"] && h["box-off"] && h["shright-off"] && !h["shleft-off"] && !h["shoulder-off"] && !h["bridge-off"], JSON.stringify(h));
check("L7 やめた位置(顔の4点)だけの保存は、最初の設定にする", JSON.stringify(readPlaces(JSON.stringify({ ...none, chin: true, top: true }))) === JSON.stringify(d));
console.log(failures.length ? "\n失敗: " + failures.length : "\nすべて OK");
process.exit(failures.length ? 1 : 0);
