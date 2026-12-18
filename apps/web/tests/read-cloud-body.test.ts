import { describe, expect, it, vi } from "vitest";
import { CLOUD_BODY_LIMIT, readCloudBody } from "../lib/read-cloud-body";

function chunks(...values: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const value of values) controller.enqueue(value);
      controller.close();
    },
  });
}

describe("bounded cloud request bodies", () => {
  it("preserves complete JSON bytes and accepts the exact limit", async () => {
    const bytes = new TextEncoder().encode('{"confirmation":"DELETE"}');
    await expect(readCloudBody(chunks(bytes.slice(0, 4), bytes.slice(4)))).resolves.toEqual(bytes);
    await expect(readCloudBody(chunks(new Uint8Array(CLOUD_BODY_LIMIT)))).resolves.toHaveLength(CLOUD_BODY_LIMIT);
  });

  it("rejects oversized bodies before forwarding", async () => {
    await expect(readCloudBody(chunks(new Uint8Array(CLOUD_BODY_LIMIT), new Uint8Array(1)))).rejects.toMatchObject({ status: 413 });
  });

  it("times out a partial body and cancels the reader without waiting for cancellation", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([123]));
      },
      cancel,
    });
    await expect(readCloudBody(body, 20)).rejects.toMatchObject({ status: 408 });
    expect(cancel).toHaveBeenCalledOnce();
    expect(body.locked).toBe(false);
  });

  it("returns a controlled error for a failed body stream", async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error("connection lost"));
      },
    });
    await expect(readCloudBody(body)).rejects.toMatchObject({ status: 400 });
  });
});
