export function parseTrustProxy(value: string | undefined): boolean | number | string {
  const raw = value?.normalize("NFKC").trim();
  if (!raw) return 1;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw.toLowerCase() === "true") return true;
  if (raw.toLowerCase() === "false") return false;
  return raw;
}
