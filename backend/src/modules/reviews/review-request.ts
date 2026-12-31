export const REVIEW_REQUEST_TEMPLATE_KEY = "review_request";
/** Time for the customer to actually try the products. */
export const REVIEW_REQUEST_DELAY_DAYS = 5;
/** Older deliveries are skipped, so enabling this never emails the whole order history. */
export const REVIEW_REQUEST_MAX_AGE_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

export function reviewRequestWindow(now: Date) {
  return {
    gte: new Date(now.getTime() - REVIEW_REQUEST_MAX_AGE_DAYS * DAY_MS),
    lte: new Date(now.getTime() - REVIEW_REQUEST_DELAY_DAYS * DAY_MS),
  };
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function buildReviewLinksMarkup(siteUrl: string, products: Array<{ name: string; slug: string }>): string {
  const base = siteUrl.replace(/\/$/, "");
  return products
    .map((p) => `<a href="${base}/product/${encodeURIComponent(p.slug)}#reviews" style="display:block;padding:12px 0;border-bottom:1px solid #f1f5f9;font-weight:700;text-decoration:underline;">Review ${escapeHtml(p.name)}</a>`)
    .join("");
}
