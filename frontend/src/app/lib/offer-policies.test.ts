import assert from "node:assert/strict";
import test from "node:test";
import { buildReturnPolicy, buildShippingDetails, getPudoPrices } from "./offer-policies";

test("shipping details use the live PUDO prices", () => {
  const details = buildShippingDetails({ locker: { price: 69 }, door: { price: 179 } });
  assert.deepEqual(details?.map((d) => d.shippingRate.value), ["69.00", "179.00"]);
  assert.equal(details?.[0].shippingRate.currency, "ZAR");
});

test("shipping details are omitted when no rate is available", () => {
  assert.equal(buildShippingDetails(null), undefined);
  assert.equal(buildShippingDetails({ locker: null, door: null }), undefined);
  assert.deepEqual(getPudoPrices({ locker: { price: 0 }, door: { price: 179 } }), [179]);
});

test("return policy makes the buyer responsible for return shipping", () => {
  const policy = buildReturnPolicy("https://mydearbody.co.za/returns");
  assert.equal(policy.merchantReturnDays, 30);
  assert.equal(policy.returnFees, "https://schema.org/ReturnFeesCustomerResponsibility");
});
