export const CLOUD_BODY_LIMIT = 65_536;
export const CLOUD_BODY_TIMEOUT_MS = 10_000;

export class CloudBodyError extends Error {
  constructor(
    public readonly status: 400 | 408 | 413,
    message: string,
  ) {
    super(message);
  }
}

/** Read at most 64 KiB within a single deadline, including slow partial bodies. */
export async function readCloudBody(
  body: ReadableStream<Uint8Array>,
  timeoutMs = CLOUD_BODY_TIMEOUT_MS,
): Promise<Uint8Array> {
  const reader = body.getReader();
  const bounded = new Uint8Array(CLOUD_BODY_LIMIT);
  let length = 0;
  let complete = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new CloudBodyError(408, "Request body timed out.")),
      timeoutMs,
    );
  });

  try {
    while (true) {
      const { value, done } = await Promise.race([reader.read(), deadline]);
      if (done) {
        complete = true;
        return bounded.slice(0, length);
      }
      if (length + value.length > bounded.length) {
        throw new CloudBodyError(413, "Request exceeds 64 KiB.");
      }
      bounded.set(value, length);
      length += value.length;
    }
  } catch (cause) {
    if (cause instanceof CloudBodyError) throw cause;
    throw new CloudBodyError(400, "Request body could not be read.");
  } finally {
    clearTimeout(timer);
    // Cancellation is best effort: waiting for it can itself hang.
    if (!complete) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
