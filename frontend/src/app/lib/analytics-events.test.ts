import assert from "node:assert/strict";
import test from "node:test";
import { cleanTrackingUrl, isPrivatePath, toGa4Items } from "./analytics-events";

test("reset tokens and order ids are stripped, campaign tags are kept", () => {
  assert.equal(cleanTrackingUrl("https://x.co/account/reset-password?token=secret&email=a%40b.co"), "https://x.co/account/reset-password");
  assert.equal(cleanTrackingUrl("https://x.co/checkout?orderId=abc&cancelled=1"), "https://x.co/checkout");
  assert.equal(cleanTrackingUrl("https://x.co/product/a?utm_source=ig&gclid=1&foo=2#reviews"), "https://x.co/product/a?utm_source=ig&gclid=1");
});

test("the reset password page is private", () => {
  assert.equal(isPrivatePath("/account/reset-password"), true);
  assert.equal(isPrivatePath("/checkout"), false);
});

test("cart lines map to GA4 items", () => {
  assert.deepEqual(toGa4Items([{ product: { id: "p1", name: "Mist", price: 99, brand: "DEAR Body", category: "Mist" }, quantity: 2 }]), [
    { item_id: "p1", item_name: "Mist", item_brand: "DEAR Body", item_category: "Mist", price: 99, quantity: 2 },
  ]);
});
