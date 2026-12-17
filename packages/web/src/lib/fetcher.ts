export class FetchError extends Error {
  status: number;
  info: unknown;

  constructor(message: string, status: number, info: unknown) {
    super(message);
    this.status = status;
    this.info = info;
  }
}

export async function fetcher<T = unknown>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const info = await readResponseBody(res);
    throw new FetchError(
      responseErrorMessage(info, res.status),
      res.status,
      info
    );
  }
  return readResponseBody(res) as Promise<T>;
}

export async function readResponseBody(res: Response): Promise<unknown> {
  const text = await readResponseText(res);
  if (!text) return {};
  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try { return JSON.parse(text); } catch { return { error: text }; }
  }
  return { error: text };
}

async function readResponseText(res: Response, maxBytes = 10 * 1024 * 1024): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return "Response too large";
    }
    text += decoder.decode(value, { stream: true });
  }
}

export function responseErrorMessage(body: unknown, status: number, fallback = `Request failed: ${status}`): string {
  if (body && typeof body === "object") {
    const error = (body as { error?: unknown }).error;
    if (typeof error === "string" && error.trim()) return error;
  }
  return fallback;
}
