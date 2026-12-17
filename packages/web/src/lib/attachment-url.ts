const CANONICAL_UPLOAD_PATH_RE = /^\/uploads\/[0-9a-f]{32}$/i;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const ENCODED_CONTROL_CHAR_RE = /%(?:0[0-9a-f]|1[0-9a-f]|7f)/i;

function canonicalUploadPath(pathname: string) {
  try {
    const decoded = decodeURIComponent(pathname);
    return CANONICAL_UPLOAD_PATH_RE.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function configuredAttachmentOrigins() {
  return (process.env.NEXT_PUBLIC_ATTACHMENT_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function normalizeOrigins(origins: string[]) {
  return origins.flatMap((origin) => {
    try {
      return [new URL(origin).origin];
    } catch {
      return [];
    }
  });
}

export function safeAttachmentUrl(raw: string, origin = typeof window !== "undefined" ? window.location.origin : undefined) {
  const value = raw.trim();
  if (!value || CONTROL_CHAR_RE.test(value)) return null;

  try {
    const explicitOrigin = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) || value.startsWith("//");
    const trustedOrigins = normalizeOrigins([origin ?? "", ...configuredAttachmentOrigins()]);
    const baseOrigin = trustedOrigins[0] ?? "http://attachment.local";
    const url = new URL(value, baseOrigin);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || (explicitOrigin && !trustedOrigins.includes(url.origin))) return null;
    const pathname = canonicalUploadPath(url.pathname);
    if (!pathname) return null;
    if (ENCODED_CONTROL_CHAR_RE.test(url.search) || ENCODED_CONTROL_CHAR_RE.test(url.hash)) return null;
    const path = `${pathname}${url.search}${url.hash}`;
    return !explicitOrigin || url.origin === baseOrigin ? path : `${url.origin}${path}`;
  } catch {
    return null;
  }
}
