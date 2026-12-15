export const scanLimits = {
  fileBytes: 10 * 1024 * 1024,
  pages: 5,
  renderPixels: 4_000_000,
  sourcePixels: 32_000_000,
  sourceSide: 12000,
};
export type ImageKind = "png" | "jpeg" | "webp";
export type DocumentKind = ImageKind | "pdf";
export type Crop = { left: number; top: number; right: number; bottom: number };
export const fullCrop: Crop = { left: 0, top: 0, right: 0, bottom: 0 };

export function inspect(bytes: Uint8Array): {
  kind: DocumentKind;
  width?: number;
  height?: number;
} {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const tag = (offset: number, n: number) =>
    String.fromCharCode(...bytes.subarray(offset, offset + n));
  const checked = (kind: ImageKind, width: number, height: number) => {
    if (
      width < 1 ||
      height < 1 ||
      width * height > scanLimits.sourcePixels ||
      Math.max(width, height) > scanLimits.sourceSide
    )
      throw new Error(
        "Image dimensions are too large. Resize the original or take a smaller photo.",
      );
    return { kind, width, height };
  };
  if (tag(0, 5) === "%PDF-") return { kind: "pdf" };
  if (
    bytes.length >= 24 &&
    tag(0, 8) === "\x89PNG\r\n\x1a\n" &&
    tag(12, 4) === "IHDR"
  )
    return checked("png", d.getUint32(16), d.getUint32(20));
  if (bytes.length >= 30 && tag(0, 4) === "RIFF" && tag(8, 4) === "WEBP") {
    if (tag(12, 4) === "VP8X") {
      if (bytes[20] & 2) throw new Error("Use a still WebP image.");
      const readUInt24LE = (offset: number) =>
        bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
      return checked(
        "webp",
        readUInt24LE(24) + 1,
        readUInt24LE(27) + 1,
      );
    }
    if (tag(12, 4) === "VP8L" && bytes[20] === 0x2f) {
      const size = d.getUint32(21, true);
      return checked("webp", (size & 0x3fff) + 1, ((size >>> 14) & 0x3fff) + 1);
    }
    if (
      tag(12, 4) === "VP8 " &&
      bytes[23] === 0x9d &&
      bytes[24] === 1 &&
      bytes[25] === 0x2a
    )
      return checked(
        "webp",
        d.getUint16(26, true) & 0x3fff,
        d.getUint16(28, true) & 0x3fff,
      );
  }
  if (bytes[0] === 255 && bytes[1] === 216) {
    for (let pos = 2; pos + 9 < bytes.length;) {
      if (bytes[pos++] !== 255) break;
      while (bytes[pos] === 255) pos++;
      const marker = bytes[pos++];
      if (marker === 218 || marker === 217 || pos + 2 > bytes.length) break;
      const length = d.getUint16(pos);
      if (length < 2 || pos + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8)
        return checked("jpeg", d.getUint16(pos + 5), d.getUint16(pos + 3));
      pos += length;
    }
  }
  throw new Error("Choose a valid JPG, PNG, WebP or PDF.");
}

export async function readFile(file: File) {
  if (!file.size || file.size > scanLimits.fileBytes)
    throw new Error("Choose a file between 1 byte and 10 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = inspect(bytes);
  const mime = info.kind === "pdf" ? "application/pdf" : "image/" + info.kind;
  if (
    file.type &&
    file.type !== "application/octet-stream" &&
    file.type.toLowerCase() !== mime
  )
    throw new Error("The file contents do not match its format.");
  return { bytes, info };
}

export function canvasOf(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(width));
  canvas.height = Math.max(1, Math.floor(height));
  return canvas;
}
export function clear(canvas: HTMLCanvasElement) {
  canvas.width = canvas.height = 0;
}

export function prepare(
  source: CanvasImageSource,
  width: number,
  height: number,
  rotation: number,
  crop: Crop,
  enhance: boolean,
  pixels: number,
) {
  const sx = (width * crop.left) / 100,
    sy = (height * crop.top) / 100;
  const sw = (width * (100 - crop.left - crop.right)) / 100,
    sh = (height * (100 - crop.top - crop.bottom)) / 100;
  const scale = Math.min(
    1,
    Math.sqrt(pixels / (sw * sh)),
    4096 / Math.max(sw, sh),
  );
  const rotated = rotation % 180 !== 0;
  const canvas = canvasOf(
    (rotated ? sh : sw) * scale,
    (rotated ? sw : sh) * scale,
  );
  const ctx = canvas.getContext("2d", { alpha: false })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  if (enhance) ctx.filter = "grayscale(1) contrast(1.28)";
  ctx.drawImage(
    source,
    sx,
    sy,
    sw,
    sh,
    (-sw * scale) / 2,
    (-sh * scale) / 2,
    sw * scale,
    sh * scale,
  );
  return canvas;
}
