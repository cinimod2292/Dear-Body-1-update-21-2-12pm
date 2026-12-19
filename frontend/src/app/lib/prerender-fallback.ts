// Build-time prerendered pages (scripts/prerender-seo.mjs) put route-specific
// content inside #root, marked with data-prerender-path. React replaces #root
// on mount, so we capture that markup first and let pages show it while their
// API data is loading or if the request fails. Crawlers that render the page
// then still see the product/article text instead of an empty body.

let captured: { path: string; html: string } | null = null;

export function capturePrerenderFallback(root: HTMLElement | null) {
  try {
    const el = root?.querySelector<HTMLElement>("[data-prerender-path]");
    const main = el?.querySelector("main");
    const path = el?.getAttribute("data-prerender-path");
    if (path && main) captured = { path, html: main.innerHTML };
  } catch {
    captured = null;
  }
}

/** Prerendered HTML for this pathname, if the initial page load was that route. */
export function getPrerenderFallback(pathname: string): string | null {
  if (!captured) return null;
  const norm = (p: string) => decodeURIComponent(p).replace(/\/+$/, "");
  return norm(captured.path) === norm(pathname) ? captured.html : null;
}
