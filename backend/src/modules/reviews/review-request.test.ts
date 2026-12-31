import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_EMAIL_TEMPLATES } from "../email-templates/default-templates.js";
import { buildReviewLinksMarkup, REVIEW_REQUEST_TEMPLATE_KEY, reviewRequestWindow } from "./review-request.js";

test("review requests cover deliveries between 5 and 14 days old", () => {
  const window = reviewRequestWindow(new Date("2026-12-31T00:00:00.000Z"));
  assert.equal(window.lte.toISOString(), "2026-12-26T00:00:00.000Z");
  assert.equal(window.gte.toISOString(), "2026-12-17T00:00:00.000Z");
});

test("review links point at the product review form and escape names", () => {
  const html = buildReviewLinksMarkup("https://mydearbody.co.za/", [{ name: "Mist <b>&", slug: "mist-30ml" }]);
  assert.match(html, /href="https:\/\/mydearbody\.co\.za\/product\/mist-30ml#reviews"/);
  assert.match(html, /Review Mist &lt;b&gt;&amp;</);
});

test("the review request template exists and lists the products", () => {
  const template = DEFAULT_EMAIL_TEMPLATES.find((item) => item.key === REVIEW_REQUEST_TEMPLATE_KEY);
  assert.ok(template);
  assert.match(template.htmlBody, /{{reviewLinks}}/);
});
