/** Response parsing, control-character stripping, fence removal, and error text. */

export const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

export type TransportResult = { ok: true; text: string } | { ok: false; error: string };

export type ApiCall = {
  url: string;
  apiKey: string;
  body: string;
  timeout: number;
  fetchImpl?: typeof fetch;
};

/** Call the API. The key travels in a header object, never in process arguments. */
export async function callApi(call: ApiCall): Promise<TransportResult> {
  const doFetch = call.fetchImpl ?? globalThis.fetch;
  let response: Response;
  try {
    response = await doFetch(call.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": call.apiKey,
      },
      body: call.body,
      signal: AbortSignal.timeout(call.timeout * 1000),
    });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    return { ok: false, error: "response larger than 10 MiB" };
  }
  return { ok: true, text: new TextDecoder().decode(bytes) };
}

export type ParsedResponse = { msg: string; error: string };

/** jq equivalent: join all candidate part texts; fall back to error.message. */
export function parseResponse(text: string, transportError = ""): ParsedResponse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { msg: "", error: transportError };
  }
  const root = parsed as Record<string, unknown> | null;
  const parts = (root?.candidates as unknown[] | undefined)?.[0];
  const list = (
    (parts as Record<string, unknown> | undefined)?.content as Record<string, unknown> | undefined
  )?.parts;
  const msg = Array.isArray(list)
    ? list.map((p) => (p as Record<string, unknown>)?.text ?? "").join("")
    : "";
  if (msg) return { msg, error: "" };
  const err = (root?.error as Record<string, unknown> | undefined)?.message;
  return {
    msg: "",
    error: typeof err === "string" && err ? err : transportError,
  };
}

/** `tr -d '\000-\010\013-\037\177' | tr '\t' ' '`. */
export function stripControls(s: string): string {
  return s.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\t/g, " ");
}

/** First 200 bytes with C0/DEL controls removed (matches `head -c 200`). */
export function formatErrorText(s: string): string {
  return Buffer.from(stripControls(s), "utf8").subarray(0, 200).toString("utf8");
}

/** sed line helpers. A trailing newline terminates the last line; it is not a new line. */
function linesOf(s: string): string[] {
  const parts = s.split("\n");
  return s.endsWith("\n") ? parts.slice(0, -1) : parts;
}

function emitLines(lines: string[]): string {
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** `sed -E -e '/^[[:space:]]*[`~]{3,}([A-Za-z0-9_.+#-]+)?[[:space:]]*$/d'` */
function dropFenceLines(s: string): string {
  const re = /^[ \t\r\v\f]*[`~]{3,}[A-Za-z0-9_.+#-]*[ \t\r\v\f]*$/;
  return emitLines(linesOf(s).filter((line) => !re.test(line)));
}

/** `sed -e '/[^[:space:]]/,$!d'` — drop leading whitespace-only lines. */
export function dropLeadingBlankLines(s: string): string {
  const lines = linesOf(s);
  const idx = lines.findIndex((line) => /[^ \t\r\v\f]/.test(line));
  return idx < 0 ? "" : emitLines(lines.slice(idx));
}

/** Full response-to-message cleanup before post-processing. */
export function cleanResponse(msg: string): string {
  // The reference assigns this through `$(...)`, which strips trailing newlines.
  return dropLeadingBlankLines(dropFenceLines(stripControls(msg))).replace(/\n+$/, "");
}
