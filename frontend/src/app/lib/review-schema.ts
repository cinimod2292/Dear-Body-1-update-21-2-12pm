export type SchemaReview = {
  reviewerName: string;
  rating: number;
  title?: string | null;
  body?: string | null;
  createdAt: string;
};

/** schema.org Review entries for approved reviews. Undefined when there are none, so nothing is invented. */
export function buildReviewSchema(reviews: SchemaReview[] | undefined) {
  if (!reviews?.length) return undefined;
  return reviews.map((review) => ({
    "@type": "Review",
    author: { "@type": "Person", name: review.reviewerName },
    datePublished: review.createdAt.slice(0, 10),
    reviewRating: { "@type": "Rating", ratingValue: review.rating, bestRating: "5", worstRating: "1" },
    name: review.title || undefined,
    reviewBody: review.body || undefined,
  }));
}
