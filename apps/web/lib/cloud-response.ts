/** Do not send upstream hosting error pages through the private JSON API. */
export function cloudResponse(response: Response): Response {
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (response.status === 204) return new Response(null, { status: 204, headers });
  const contentType = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json" && !contentType?.endsWith("+json")) {
    void response.body?.cancel().catch(() => undefined);
    return Response.json(
      { error: { message: "The account API is temporarily unavailable. Please try again." } },
      { status: 502, headers },
    );
  }
  headers.set("Content-Type", "application/json");
  const retryAfter = response.headers.get("Retry-After");
  if (response.status === 429 && retryAfter) headers.set("Retry-After", retryAfter);
  return new Response(response.body, { status: response.status, headers });
}
