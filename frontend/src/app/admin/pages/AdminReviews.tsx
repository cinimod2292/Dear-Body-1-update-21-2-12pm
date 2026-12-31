import { useEffect, useState } from "react";
import { toast } from "sonner";
import { apiRequest } from "../api/client";
import { useAdminAuth } from "../context/AdminAuthContext";
import { hasPermission } from "../permissions";
import { AdminPagination } from "../components/AdminPagination";
import { EmptyState, ErrorState, LoadingState } from "../components/AdminState";
import { formatAdminDate } from "../../lib/datetime";

type ReviewStatus = "PENDING" | "APPROVED" | "REJECTED";

interface AdminReview {
  id: string;
  reviewerName: string;
  reviewerEmail?: string | null;
  rating: number;
  title?: string | null;
  body?: string | null;
  status: ReviewStatus;
  verifiedPurchase: boolean;
  adminReply?: string | null;
  createdAt: string;
  product: { id: string; name: string; slug: string };
}

const TABS: Array<{ value: ReviewStatus | "ALL"; label: string }> = [
  { value: "PENDING", label: "Pending" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ALL", label: "All" },
];

const STATUS_STYLES: Record<ReviewStatus, string> = {
  PENDING: "bg-yellow-50 text-yellow-700",
  APPROVED: "bg-green-50 text-green-700",
  REJECTED: "bg-red-50 text-red-700",
};

export default function AdminReviews() {
  const { session } = useAdminAuth();
  const token = session?.accessToken;
  const canWrite = hasPermission(session?.permissions ?? [], "crm:write");

  const [status, setStatus] = useState<ReviewStatus | "ALL">("PENDING");
  const [page, setPage] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviews, setReviews] = useState<AdminReview[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let isCancelled = false;
    const params = new URLSearchParams({ page: String(page), perPage: "20" });
    if (status !== "ALL") params.set("status", status);

    setLoading(true);
    setError(null);
    apiRequest<{ data: { reviews: AdminReview[]; totalPages: number } }>(`/admin/reviews?${params}`, {}, token)
      .then((res) => {
        if (isCancelled) return;
        const lastPage = Math.max(1, res.data.totalPages);
        setTotalPages(lastPage);
        // Moderating the last item on a page can leave that page empty.
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setReviews(res.data.reviews);
        setReplies(Object.fromEntries(res.data.reviews.map((r) => [r.id, r.adminReply ?? ""])));
      })
      .catch((err) => {
        if (!isCancelled) setError(err instanceof Error ? err.message : "Failed to load reviews");
      })
      .finally(() => {
        if (!isCancelled) setLoading(false);
      });

    return () => {
      isCancelled = true;
    };
  }, [token, status, page, refreshKey]);

  const moderate = async (review: AdminReview, nextStatus: "APPROVED" | "REJECTED", message: string) => {
    if (!token) return;
    setSavingId(review.id);
    try {
      await apiRequest(`/admin/reviews/${review.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus, adminReply: replies[review.id] ?? "" }),
      }, token);
      toast.success(message);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update review");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-2xl font-black text-gray-900">Reviews</h2>
        <p className="text-sm text-gray-500">Approved reviews show on the product page and are shared with Google.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            aria-pressed={status === tab.value}
            onClick={() => { setStatus(tab.value); setPage(1); }}
            className={`px-3 py-2 rounded-lg text-sm ${status === tab.value ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-600"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? <LoadingState label="Loading reviews..." />
        : error ? <ErrorState message={error} onRetry={() => setRefreshKey((k) => k + 1)} />
        : reviews.length === 0 ? <EmptyState label={status === "ALL" ? "No reviews yet." : `No ${status.toLowerCase()} reviews.`} />
        : (
          <div className="space-y-3">
            {reviews.map((review) => {
              const saving = savingId === review.id;
              const replyChanged = (replies[review.id] ?? "").trim() !== (review.adminReply ?? "");
              return (
                <article key={review.id} className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <a href={`/product/${review.product.slug}`} target="_blank" rel="noreferrer" className="font-semibold text-gray-900 hover:underline">
                        {review.product.name}
                      </a>
                      <p className="text-xs text-gray-500">
                        {review.reviewerName}
                        {review.reviewerEmail ? ` · ${review.reviewerEmail}` : ""}
                        {` · ${formatAdminDate(review.createdAt)}`}
                        {review.verifiedPurchase ? " · Verified purchase" : ""}
                      </p>
                    </div>
                    <span className={`text-xs px-2 py-1 rounded-full ${STATUS_STYLES[review.status]}`}>{review.status}</span>
                  </div>

                  <p className="text-yellow-500" aria-label={`${review.rating} out of 5 stars`}>
                    {"★".repeat(review.rating)}<span className="text-gray-200">{"★".repeat(5 - review.rating)}</span>
                  </p>
                  {review.title && <p className="font-semibold text-gray-900">{review.title}</p>}
                  {review.body && <p className="text-sm text-gray-700 whitespace-pre-line break-words">{review.body}</p>}

                  {canWrite ? (
                    <>
                      <label className="block text-xs text-gray-500">
                        Public reply (optional)
                        <textarea
                          rows={2}
                          className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-900"
                          value={replies[review.id] ?? ""}
                          onChange={(e) => setReplies((prev) => ({ ...prev, [review.id]: e.target.value }))}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {review.status !== "APPROVED" && (
                          <button type="button" disabled={saving} onClick={() => moderate(review, "APPROVED", "Review approved")} className="px-4 py-2 rounded-lg bg-gray-900 text-white text-sm disabled:opacity-50">Approve</button>
                        )}
                        {review.status !== "REJECTED" && (
                          <button type="button" disabled={saving} onClick={() => moderate(review, "REJECTED", "Review rejected")} className="px-4 py-2 rounded-lg border border-red-200 text-red-700 text-sm disabled:opacity-50">Reject</button>
                        )}
                        {review.status === "APPROVED" && (
                          <button type="button" disabled={saving || !replyChanged} onClick={() => moderate(review, "APPROVED", "Reply saved")} className="px-4 py-2 rounded-lg border border-gray-200 text-sm disabled:opacity-50">Save reply</button>
                        )}
                      </div>
                    </>
                  ) : review.adminReply ? <p className="text-sm text-gray-600">Reply: {review.adminReply}</p> : null}
                </article>
              );
            })}
          </div>
        )}

      <AdminPagination page={page} totalPages={totalPages} onChange={setPage} />
    </div>
  );
}
