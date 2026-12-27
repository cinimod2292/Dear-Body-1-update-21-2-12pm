export type PudoShippingOptions = {
  locker?: { price: number } | null;
  door?: { price: number } | null;
} | null;

// Keep these in step with the published policies at /returns and /shipping.
export const RETURN_WINDOW_DAYS = 30;
const HANDLING_DAYS = { min: 1, max: 2 };
const TRANSIT_DAYS = { min: 2, max: 7 };

const dayRange = (range: { min: number; max: number }) => ({
  "@type": "QuantitativeValue",
  minValue: range.min,
  maxValue: range.max,
  unitCode: "DAY",
});

/** Valid PUDO prices, cheapest first. */
export function getPudoPrices(options: PudoShippingOptions): number[] {
  return [options?.locker, options?.door]
    .filter((option) => option != null && option.price != null)
    .map((option) => Number(option!.price))
    .filter((price) => Number.isFinite(price) && price > 0)
    .sort((a, b) => a - b);
}

/** One entry per PUDO service. Undefined when no live rate is known, so a price is never guessed. */
export function buildShippingDetails(options: PudoShippingOptions) {
  const prices = getPudoPrices(options);
  if (!prices.length) return undefined;
  return prices.map((price) => ({
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: price.toFixed(2), currency: "ZAR" },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: "ZA" },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: dayRange(HANDLING_DAYS),
      transitTime: dayRange(TRANSIT_DAYS),
    },
  }));
}

/** Unopened items only; the buyer arranges and pays for return shipping. */
export function buildReturnPolicy(policyUrl: string) {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: "ZA",
    returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
    merchantReturnDays: RETURN_WINDOW_DAYS,
    returnMethod: "https://schema.org/ReturnByMail",
    returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
    merchantReturnLink: policyUrl,
  };
}
