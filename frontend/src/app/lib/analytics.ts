/**
 * GA4, Meta Pixel and Clarity.
 * Configure via VITE_GA4_MEASUREMENT_ID, VITE_META_PIXEL_ID and VITE_CLARITY_ID.
 * With no IDs set, every function here is a no-op.
 *
 * GA4 page views are sent from here on each route change. In the GA4 web stream, turn off
 * Enhanced measurement > Page views > "Page changes based on browser history events",
 * otherwise each navigation is counted twice.
 */
import { cleanTrackingUrl, isPrivatePath, toGa4Item, toGa4Items, type TrackedProduct } from "./analytics-events";

const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
const GA4_ID = env.VITE_GA4_MEASUREMENT_ID?.trim();
const META_PIXEL_ID = env.VITE_META_PIXEL_ID?.trim();
const CLARITY_ID = env.VITE_CLARITY_ID?.trim();
const CURRENCY = "ZAR";
const PENDING_PURCHASE_PREFIX = "pending_purchase:";

declare global {
  interface Window {
    gtag?: (...args: any[]) => void;
    dataLayer?: any[];
    fbq?: (...args: any[]) => void;
    _fbq?: any;
    clarity?: (...args: any[]) => void;
  }
}

let queuesReady = false;
let scriptsLoaded = false;

function trackingAllowed(): boolean {
  return typeof window !== "undefined" && !/^\/(admin|builder-preview)(\/|$)/.test(window.location.pathname);
}

/**
 * Creates the GA4 and Pixel queues without downloading anything. Events sent before
 * the scripts arrive (the first page view, for one) wait in the queue instead of being lost.
 */
function ensureQueues() {
  if (queuesReady || !trackingAllowed()) return;
  queuesReady = true;

  if (GA4_ID) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      window.dataLayer!.push(arguments);
    };
    window.gtag("js", new Date());
    window.gtag("set", { page_location: cleanTrackingUrl(window.location.href) });
    window.gtag("config", GA4_ID, { send_page_view: false });
  }

  if (META_PIXEL_ID && !window.fbq) {
    const queue: any = function (...args: any[]) {
      if (queue.callMethod) queue.callMethod(...args);
      else queue.queue.push(args);
    };
    queue.push = queue;
    queue.loaded = true;
    queue.version = "2.0";
    queue.queue = [];
    // Page views are sent on route changes below, not guessed from browser history.
    queue.disablePushState = true;
    window.fbq = queue;
    window._fbq = queue;
    window.fbq!("set", "autoConfig", false, META_PIXEL_ID);
    window.fbq!("init", META_PIXEL_ID);
  }
}

function addScript(src: string) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function loadClarity() {
  if (!CLARITY_ID) return;
  const w = window as any;
  w.clarity = w.clarity || function () { (w.clarity.q = w.clarity.q || []).push(arguments); };
  addScript(`https://www.clarity.ms/tag/${CLARITY_ID}`);
}

/** Downloads the tracking scripts. Called once the page is idle. */
export function initAnalytics() {
  if (scriptsLoaded || !trackingAllowed()) return;
  scriptsLoaded = true;
  ensureQueues();
  if (GA4_ID) addScript(`https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`);
  if (META_PIXEL_ID) addScript("https://connect.facebook.net/en_US/fbevents.js");
  loadClarity();
}

function ga4(event: string, params: Record<string, unknown> = {}) {
  ensureQueues();
  if (GA4_ID) window.gtag?.("event", event, params);
}

function pixel(event: string, params?: Record<string, unknown>, options?: { eventID: string }) {
  ensureQueues();
  // The Pixel always sends the full address, which can hold a reset token.
  if (!META_PIXEL_ID || isPrivatePath(window.location.pathname)) return;
  if (options) window.fbq?.("track", event, params ?? {}, options);
  else window.fbq?.("track", event, params);
}

export function trackPageViewEvent() {
  ensureQueues();
  const location = cleanTrackingUrl(window.location.href);
  if (GA4_ID) window.gtag?.("set", { page_location: location });
  ga4("page_view", { page_location: location, page_title: document.title });
  pixel("PageView");
}

type CartLine = { product: TrackedProduct; quantity: number };

const cartValue = (lines: CartLine[]) =>
  Number(lines.reduce((sum, { product, quantity }) => sum + product.price * quantity, 0).toFixed(2));

const pixelContents = (lines: CartLine[]) => ({
  content_type: "product",
  content_ids: lines.map(({ product }) => product.id),
  contents: lines.map(({ product, quantity }) => ({ id: product.id, quantity })),
});

export function trackViewItem(product: TrackedProduct) {
  ga4("view_item", { currency: CURRENCY, value: product.price, items: [toGa4Item(product, 1)] });
  pixel("ViewContent", { ...pixelContents([{ product, quantity: 1 }]), content_name: product.name, value: product.price, currency: CURRENCY });
}

export function trackAddToCart(product: TrackedProduct, quantity: number) {
  const lines = [{ product, quantity }];
  ga4("add_to_cart", { currency: CURRENCY, value: cartValue(lines), items: toGa4Items(lines) });
  pixel("AddToCart", { ...pixelContents(lines), content_name: product.name, value: cartValue(lines), currency: CURRENCY });
}

export function trackRemoveFromCart(product: TrackedProduct, quantity: number) {
  const lines = [{ product, quantity }];
  ga4("remove_from_cart", { currency: CURRENCY, value: cartValue(lines), items: toGa4Items(lines) });
}

export function trackViewCart(lines: CartLine[]) {
  ga4("view_cart", { currency: CURRENCY, value: cartValue(lines), items: toGa4Items(lines) });
}

export function trackBeginCheckout(lines: CartLine[]) {
  ga4("begin_checkout", { currency: CURRENCY, value: cartValue(lines), items: toGa4Items(lines) });
  pixel("InitiateCheckout", {
    ...pixelContents(lines),
    value: cartValue(lines),
    currency: CURRENCY,
    num_items: lines.reduce((sum, line) => sum + line.quantity, 0),
  });
}

export function trackAddShippingInfo(lines: CartLine[], shippingTier: string) {
  ga4("add_shipping_info", { currency: CURRENCY, value: cartValue(lines), shipping_tier: shippingTier, items: toGa4Items(lines) });
}

export function trackAddPaymentInfo(lines: CartLine[], paymentType: string) {
  ga4("add_payment_info", { currency: CURRENCY, value: cartValue(lines), payment_type: paymentType, items: toGa4Items(lines) });
  pixel("AddPaymentInfo", { ...pixelContents(lines), value: cartValue(lines), currency: CURRENCY });
}

export type PendingPurchase = {
  orderId: string;
  orderNumber: string;
  total: number;
  shipping: number;
  tax: number;
  coupon?: string;
  lines: CartLine[];
};

/**
 * Paying happens on the gateway's site, which unloads this page. Keep what was bought so the
 * purchase can be reported once the customer is back and the order is confirmed as paid.
 */
export function rememberPendingPurchase(purchase: PendingPurchase) {
  if (!GA4_ID && !META_PIXEL_ID) return;
  try {
    const lines = purchase.lines.map(({ product, quantity }) => ({
      product: { id: product.id, name: product.name, price: product.price, brand: product.brand, category: product.category },
      quantity,
    }));
    localStorage.setItem(PENDING_PURCHASE_PREFIX + purchase.orderId, JSON.stringify({ ...purchase, lines }));
  } catch {
    // Storage blocked or full: checkout must carry on regardless.
  }
}

/** Reports a paid order. The stored copy is removed first, so a refresh can't count it twice. */
export function trackPurchase(orderId: string) {
  let purchase: PendingPurchase | null = null;
  try {
    const key = PENDING_PURCHASE_PREFIX + orderId;
    const stored = localStorage.getItem(key);
    if (!stored) return;
    localStorage.removeItem(key);
    purchase = JSON.parse(stored) as PendingPurchase;
  } catch {
    return;
  }
  if (!purchase) return;

  ga4("purchase", {
    transaction_id: purchase.orderNumber,
    currency: CURRENCY,
    value: purchase.total,
    tax: purchase.tax,
    shipping: purchase.shipping,
    coupon: purchase.coupon,
    items: toGa4Items(purchase.lines),
  });
  pixel("Purchase", {
    ...pixelContents(purchase.lines),
    value: purchase.total,
    currency: CURRENCY,
    num_items: purchase.lines.reduce((sum, line) => sum + line.quantity, 0),
  }, { eventID: purchase.orderNumber });
}

export function trackSearch(query: string) {
  ga4("search", { search_term: query });
  pixel("Search", { search_string: query });
}

export function trackContactLead() {
  ga4("generate_lead", { lead_source: "contact_form" });
  pixel("Contact");
}

export function trackSignUp() {
  ga4("sign_up", { method: "email" });
  pixel("CompleteRegistration");
}
