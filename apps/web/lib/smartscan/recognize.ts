import {
  canvasOf,
  clear,
  prepare,
  readFile,
  scanLimits,
  type Crop,
} from "./image";
import type { PageText } from "./extract";

export type ScanOptions = { rotation: number; crop: Crop; enhance: boolean };
type Progress = (message: string) => void;
const assets = "/smartscan-assets/v1/";
const cancelled = () => new DOMException("Scan cancelled", "AbortError");

async function bounded<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted();
  let abort: () => void = () => {};
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        abort = () => reject(signal.reason ?? cancelled());
        signal.addEventListener("abort", abort, { once: true });
      }),
    ]);
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
async function openPdf(bytes: Uint8Array, signal: AbortSignal) {
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  signal.throwIfAborted();
  const port = new Worker(assets + "pdf.worker.mjs", { type: "module" });
  const worker = pdf.PDFWorker.create({ port });
  const task = pdf.getDocument({
    data: bytes,
    worker,
    enableXfa: false,
    useWasm: false,
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    useSystemFonts: false,
    stopAtErrors: true,
    maxImageSize: scanLimits.sourcePixels,
    canvasMaxAreaInBytes: scanLimits.renderPixels * 4,
    standardFontDataUrl: assets + "fonts/",
    cMapUrl: assets + "cmaps/",
    cMapPacked: true,
  });
  const close = () => {
    // Terminate the actual worker even if a malformed document stalls it.
    void task.destroy().catch(() => {});
    worker.destroy();
    port.terminate();
  };
  try {
    const document = await bounded(task.promise, signal);
    if (document.numPages > scanLimits.pages)
      throw new Error("Choose a PDF with at most five pages.");
    return { pdf, document, close };
  } catch (error) {
    close();
    throw error;
  }
}
type PdfPage = import("pdfjs-dist").PDFPageProxy;
async function render(
  page: PdfPage,
  pixels: number,
  signal: AbortSignal,
  mode: number,
) {
  const size = page.getViewport({ scale: 1 });
  if (
    !Number.isFinite(size.width * size.height) ||
    size.width <= 0 ||
    size.height <= 0
  )
    throw new Error("PDF page has invalid dimensions.");
  const viewport = page.getViewport({
    scale: Math.min(
      3,
      Math.sqrt(pixels / (size.width * size.height)),
      4096 / Math.max(size.width, size.height),
    ),
  });
  const canvas = canvasOf(viewport.width, viewport.height);
  const job = page.render({ canvas, viewport, annotationMode: mode });
  try {
    await bounded(job.promise, signal);
    return canvas;
  } catch (error) {
    job.cancel();
    clear(canvas);
    throw error;
  }
}

async function bitmap(file: File, signal: AbortSignal) {
  const pending = createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    return await bounded(pending, signal);
  } catch (error) {
    void pending.then(
      (image) => image.close(),
      () => {},
    );
    throw error;
  }
}

export async function preview(
  file: File,
  options: ScanOptions,
  signal: AbortSignal,
) {
  const { bytes, info } = await readFile(file);
  let canvas: HTMLCanvasElement;
  if (info.kind === "pdf") {
    const doc = await openPdf(bytes, signal);
    try {
      const page = await bounded(doc.document.getPage(1), signal);
      canvas = await render(
        page,
        300_000,
        signal,
        doc.pdf.AnnotationMode.DISABLE,
      );
    } finally {
      doc.close();
    }
    const adjusted = prepare(
      canvas,
      canvas.width,
      canvas.height,
      options.rotation,
      options.crop,
      false,
      300_000,
    );
    clear(canvas);
    canvas = adjusted;
  } else {
    const image = await bitmap(file, signal);
    try {
      canvas = prepare(
        image,
        image.width,
        image.height,
        options.rotation,
        options.crop,
        false,
        300_000,
      );
    } finally {
      image.close();
    }
  }
  try {
    const blob = await bounded(
      new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      ),
      signal,
    );
    if (!blob) throw new Error("Preview unavailable.");
    return blob;
  } finally {
    clear(canvas);
  }
}

type TextItem = { str: string; transform: number[]; width: number };
export function pageLines(items: TextItem[]) {
  const rows: { y: number; items: TextItem[] }[] = [];
  for (const item of [...items]
    .sort((a, b) => b.transform[5] - a.transform[5])
    .slice(0, 5000)) {
    if (!item.str.trim()) continue;
    const y = item.transform[5];
    const row = rows.at(-1);
    if (row && Math.abs(row.y - y) <= 3) row.items.push(item);
    else rows.push({ y, items: [item] });
  }
  return rows
    .map(({ items }) => {
      let right = -Infinity;
      return items
        .sort((a, b) => a.transform[4] - b.transform[4])
        .map((item, index) => {
          const x = item.transform[4];
          const gap = x - right;
          right = x + item.width;
          return (
            (index && gap > 42 ? "   " : index && gap > 0.5 ? " " : "") +
            item.str.trim()
          );
        })
        .join("");
    })
    .join("\n")
    .slice(0, 35000);
}

export async function recognize(
  file: File,
  options: ScanOptions,
  onProgress: Progress,
  signal: AbortSignal,
) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(90000)]);
  const { bytes, info } = await readFile(file);
  deadline.throwIfAborted();
  let ocr: import("tesseract.js").Worker | undefined;
  let currentPage = 1;
  async function readImage(
    source: CanvasImageSource,
    width: number,
    height: number,
  ) {
    if (!ocr) {
      onProgress("Loading English photo recognition…");
      const { createWorker, OEM } = await import("tesseract.js");
      deadline.throwIfAborted();
      const pending = createWorker("eng", OEM.LSTM_ONLY, {
        workerPath: assets + "ocr.worker.js",
        corePath: assets + "ocr-core.wasm.js",
        langPath: assets.slice(0, -1),
        gzip: true,
        workerBlobURL: false,
        cacheMethod: "none",
        logger: ({ status, progress }) => {
          if (status === "recognizing text" && !deadline.aborted)
            onProgress(
              "Reading page " +
                currentPage +
                " · " +
                Math.round(progress * 100) +
                "%",
            );
        },
        errorHandler: () => {},
      });
      try {
        ocr = await bounded(pending, deadline);
      } catch (error) {
        void pending.then(
          (worker) => worker.terminate(),
          () => {},
        );
        throw error;
      }
    }
    const canvas = prepare(
      source,
      width,
      height,
      options.rotation,
      options.crop,
      options.enhance,
      scanLimits.renderPixels,
    );
    try {
      const { data } = await bounded(ocr.recognize(canvas), deadline);
      return data.text.slice(0, 35000);
    } finally {
      clear(canvas);
    }
  }
  const pages: PageText[] = [];
  try {
    if (info.kind !== "pdf") {
      const image = await bitmap(file, deadline);
      try {
        pages.push({
          page: 1,
          method: "ocr",
          text: await readImage(image, image.width, image.height),
        });
      } finally {
        image.close();
      }
    } else {
      const doc = await openPdf(bytes, deadline);
      try {
        for (
          currentPage = 1;
          currentPage <= doc.document.numPages;
          currentPage++
        ) {
          onProgress(
            "Checking PDF page " +
              currentPage +
              " of " +
              doc.document.numPages +
              "…",
          );
          const page = await bounded(
            doc.document.getPage(currentPage),
            deadline,
          );
          try {
            const embedded = await bounded(page.getTextContent(), deadline);
            const text = pageLines(
              embedded.items.filter((item) => "str" in item),
            );
            const usable =
              (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 35 &&
              (text.split(/\s+/).length >= 6 ||
                /\b(?:kwh|kw|voltage)\b/i.test(text));
            if (usable) pages.push({ page: currentPage, text, method: "pdf" });
            else {
              const canvas = await render(
                page,
                scanLimits.renderPixels,
                deadline,
                doc.pdf.AnnotationMode.DISABLE,
              );
              try {
                pages.push({
                  page: currentPage,
                  method: "ocr",
                  text: await readImage(canvas, canvas.width, canvas.height),
                });
              } finally {
                clear(canvas);
              }
            }
          } finally {
            page.cleanup();
          }
        }
      } finally {
        doc.close();
      }
    }
    return pages;
  } finally {
    if (ocr) await ocr.terminate();
  }
}
