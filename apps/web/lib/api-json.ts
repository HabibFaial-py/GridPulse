/** Keep transport, HTTP and parsing failures out of component error messages. */
type JsonRequestOptions = {
  callerSignal?: AbortSignal;
  allowNoContent?: boolean;
  failureMessage?: string;
  unauthorizedMessage?: string;
};

const unavailable = "The energy service is temporarily unavailable. It may be starting up. Please try again.";
const timedOut = "The request took too long. Please try again.";
const invalid = "The energy service returned an unexpected response. Please try again.";

function timeout(signal?: AbortSignal | null) {
  return signal?.aborted && signal.reason?.name === "TimeoutError";
}

function httpFailure(response: Response, options: JsonRequestOptions, body?: unknown) {
  const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
  if (typeof message === "string" && message.trim()) return new Error(message);
  if (response.status === 401 && options.unauthorizedMessage)
    return new Error(options.unauthorizedMessage);
  if (response.status === 429)
    return new Error("Too many requests. Please wait and try again.");
  if (response.status >= 500) return new Error(unavailable);
  return new Error(options.failureMessage || "Could not complete the request. Please try again.");
}

export async function requestApiJson(
  input: RequestInfo | URL,
  init: RequestInit,
  options: JsonRequestOptions = {},
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(input, init);
  } catch (cause) {
    if (options.callerSignal?.aborted && !timeout(options.callerSignal)) throw cause;
    throw new Error(timeout(init.signal) ? timedOut : unavailable);
  }
  if (response.status === 204 && options.allowNoContent) return undefined;

  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    if (options.callerSignal?.aborted && !timeout(options.callerSignal)) throw cause;
    if (timeout(init.signal)) throw new Error(timedOut);
    throw response.ok ? new Error(invalid) : httpFailure(response, options);
  }
  if (!response.ok) throw httpFailure(response, options, body);
  return body;
}
