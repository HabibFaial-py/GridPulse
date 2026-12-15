import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const root = new URL("../", import.meta.url);
const target = new URL("public/smartscan-assets/v1/", root);
await mkdir(target, { recursive: true });
const copy = (from, to) =>
  cp(new URL(from, root), new URL(to, target), { recursive: true });
const trainedData = await readFile(
  new URL("vendor/smartscan/eng.traineddata", root),
);
if (
  createHash("sha256").update(trainedData).digest("hex") !==
  "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2"
)
  throw new Error("Unexpected SmartScan English OCR data checksum.");
await Promise.all([
  copy(
    "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs",
    "pdf.worker.mjs",
  ),
  copy("node_modules/pdfjs-dist/standard_fonts", "fonts"),
  copy("node_modules/pdfjs-dist/cmaps", "cmaps"),
  copy("node_modules/pdfjs-dist/LICENSE", "LICENSE-pdfjs.txt"),
  copy("node_modules/tesseract.js/dist/worker.min.js", "ocr.worker.js"),
  copy("node_modules/tesseract.js/LICENSE.md", "LICENSE-tesseract.txt"),
  copy(
    "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
    "ocr-core.wasm.js",
  ),
  copy("node_modules/tesseract.js-core/LICENSE", "LICENSE-tesseract-core.txt"),
  copy("vendor/smartscan/LICENSE-tessdata.txt", "LICENSE-tessdata.txt"),
  writeFile(new URL("eng.traineddata.gz", target), gzipSync(trainedData)),
]);
