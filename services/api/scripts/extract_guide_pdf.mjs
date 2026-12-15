import { readFile } from "node:fs/promises";
import { createCanvas } from "../../../apps/web/node_modules/@napi-rs/canvas/index.js";
import { createWorker } from "../../../apps/web/node_modules/tesseract.js/src/index.js";
import { fileURLToPath } from "node:url";
import { getDocument } from "../../../apps/web/node_modules/pdfjs-dist/legacy/build/pdf.mjs";

const document = await getDocument({
  data: new Uint8Array(await readFile(process.argv[2])),
  isEvalSupported: false,
  useSystemFonts: true,
}).promise;
if (document.numPages > 160) throw new Error("PDF exceeds page limit");
const pages = [];
for (let i = 1; i <= document.numPages; i++) {
  const page = await document.getPage(i);
  const text = await page.getTextContent();
  pages.push(text.items.map((item) => item.str).join(" "));
  page.cleanup();
}
if (pages.every((page) => !page.trim()) && document.numPages <= 6) {
  const worker = await createWorker("eng", 1, {
    langPath: fileURLToPath(new URL("../../../apps/web/vendor/smartscan/", import.meta.url)),
    gzip: false,
    cacheMethod: "none",
  });
  try {
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const viewport = page.getViewport({ scale: 1.8 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
      const result = await worker.recognize(canvas.toBuffer("image/png"));
      pages[i - 1] = result.data.text;
      page.cleanup();
    }
  } finally {
    await worker.terminate();
  }
}
process.stdout.write(JSON.stringify(pages));
