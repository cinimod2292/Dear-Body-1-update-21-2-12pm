import assert from "node:assert/strict";
import test from "node:test";
import { buildReviewSchema } from "./review-schema";

test("no review markup without approved reviews", () => {
  assert.equal(buildReviewSchema(undefined), undefined);
  assert.equal(buildReviewSchema([]), undefined);
});

test("approved reviews map to schema.org Review", () => {
  const [review] = buildReviewSchema([
    { reviewerName: "Test Customer", rating: 4, title: null, body: "Lasts all day", createdAt: "2026-12-31T08:00:00.000Z" },
  ])!;
  assert.equal(review.author.name, "Test Customer");
  assert.equal(review.reviewRating.ratingValue, 4);
  assert.equal(review.datePublished, "2026-12-31");
  assert.equal(review.reviewBody, "Lasts all day");
  assert.equal(review.name, undefined);
});
