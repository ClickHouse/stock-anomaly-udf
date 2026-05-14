export const DEFAULT_WINDOW_SECONDS = 3600;

export const WINDOW_OPTIONS: { label: string; value: number }[] = [
  { label: "1h", value: 3600 },
  { label: "24h", value: 86400 },
  { label: "7d", value: 7 * 86400 },
];

export function parseWindowParam(
  value: string | string[] | null | undefined,
): number {
  const v = Array.isArray(value) ? value[0] : value;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_WINDOW_SECONDS;
}

// Build "?w=N" only when the value isn't the default — keeps default-window
// URLs clean.
export function buildWindowQS(windowSeconds: number): string {
  if (windowSeconds === DEFAULT_WINDOW_SECONDS) return "";
  return `?w=${windowSeconds}`;
}

export function appendWindow(href: string, windowSeconds: number): string {
  if (windowSeconds === DEFAULT_WINDOW_SECONDS) return href;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}w=${windowSeconds}`;
}

// Update the current URL's `w` param without triggering a Next navigation —
// uses window.history.replaceState so the server page isn't re-rendered.
export function persistWindowToUrl(windowSeconds: number): void {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (windowSeconds === DEFAULT_WINDOW_SECONDS) {
    params.delete("w");
  } else {
    params.set("w", String(windowSeconds));
  }
  const qs = params.toString();
  const url = qs
    ? `${window.location.pathname}?${qs}`
    : window.location.pathname;
  window.history.replaceState(null, "", url);
}
