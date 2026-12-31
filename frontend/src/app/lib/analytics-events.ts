export type TrackedProduct = { id: string; name: string; price: number; brand?: string; category?: string };

/** item_id matches g:id in the Merchant Center feed, so Google can join the two. */
export function toGa4Item(product: TrackedProduct, quantity: number) {
  return {
    item_id: product.id,
    item_name: product.name,
    item_brand: product.brand,
    item_category: product.category,
    price: product.price,
    quantity,
  };
}

export function toGa4Items(lines: Array<{ product: TrackedProduct; quantity: number }>) {
  return lines.map(({ product, quantity }) => toGa4Item(product, quantity));
}

const ALLOWED_PARAMS = /^(utm_[a-z_]+|gclid|gbraid|wbraid|dclid|srsltid|fbclid|category|brand|search)$/;

/** Keeps campaign and shop parameters only. Reset tokens and order IDs are not sent to GA4. */
export function cleanTrackingUrl(href: string): string {
  const url = new URL(href);
  for (const key of [...url.searchParams.keys()]) {
    if (!ALLOWED_PARAMS.test(key)) url.searchParams.delete(key);
  }
  url.hash = "";
  return url.toString();
}

export function isPrivatePath(pathname: string): boolean {
  return pathname.startsWith("/account/reset-password");
}
