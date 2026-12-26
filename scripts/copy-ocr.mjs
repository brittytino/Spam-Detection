// Self-hosts the text reader (Tesseract) so screenshots never touch a third-party server.
import { cpSync, mkdirSync } from "node:fs";
const mods = new URL("../node_modules/", import.meta.url);
const out = new URL("../public/ocr/", import.meta.url);
mkdirSync(out, { recursive: true });
const copy = (from, to) => cpSync(new URL(from, mods), new URL(to, out));
copy("tesseract.js/dist/worker.min.js", "worker.min.js");
copy("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz");
for (const v of ["", "-simd", "-relaxedsimd"]) copy(`tesseract.js-core/tesseract-core${v}-lstm.wasm.js`, `tesseract-core${v}-lstm.wasm.js`);
