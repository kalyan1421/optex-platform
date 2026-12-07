'use client';
import { useState, useEffect } from 'react';
import { Star, Check, Flag, MessageSquare, Search } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog';
import { Textarea } from '../ui/textarea';
import { Skeleton } from '../ui/skeleton';
import { api } from '@/lib/api';
import { Pager } from '@/lib/feedback';
import type { AdminReviewsQuery } from '@optex/api-client';

const PAGE_SIZE = 20;
const STATUS_PARAM: Record<'Pending' | 'Approved' | 'Flagged', AdminReviewsQuery['status']> = {
  Pending: 'pending',
  Approved: 'approved',
  Flagged: 'flagged',
};
type SortChoice = 'created_at:desc' | 'created_at:asc' | 'rating:desc' | 'rating:asc';

type ReviewStatus = 'Pending' | 'Approved' | 'Flagged';

interface Review {
  id: string;
  customer: string;
  product: string;
  rating: number;
  body: string;
  date: string;
  status: ReviewStatus;
  adminReply: string;
}

function StarRating({ rating }: { rating: number }) {
  return (
    <div className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`h-4 w-4 ${i <= rating ? 'fill-amber-400 text-amber-400' : 'fill-gray-200 text-gray-200'}`}
        />
      ))}
    </div>
  );
}

const STATUS_COLORS: Record<ReviewStatus, string> = {
  Pending: 'bg-yellow-100 text-yellow-700',
  Approved: 'bg-green-100 text-green-700',
  Flagged: 'bg-red-100 text-red-700',
};

export function Reviews() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'All' | ReviewStatus>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortChoice, setSortChoice] = useState<SortChoice>('created_at:desc');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  /** Per-status totals for the pills (server counts, not the loaded page). */
  const [counts, setCounts] = useState<Record<'All' | ReviewStatus, number> | null>(null);
  const [countsKey, setCountsKey] = useState(0);
  const [replyTarget, setReplyTarget] = useState<Review | null>(null);
  const [replyText, setReplyText] = useState('');
  /** The row an approve/flag request is in flight for — disables its own
   * buttons only, so a slow request on one review doesn't freeze the rest. */
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [replySaving, setReplySaving] = useState(false);
  const [replyError, setReplyError] = useState('');

  // Search, status and sort run server-side (wave 3 pagination). Debounced so
  // a keystroke is not a request; any change of query goes back to page 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    let cancelled = false;
    const statuses = ['All', 'Pending', 'Approved', 'Flagged'] as const;
    void Promise.allSettled(
      statuses.map((st) =>
        api.admin.reviews.list({
          page: 1,
          pageSize: 1,
          search: debouncedSearch || undefined,
          status: st === 'All' ? undefined : STATUS_PARAM[st],
        }),
      ),
    ).then((results) => {
      if (cancelled) return;
      const next = { All: 0, Pending: 0, Approved: 0, Flagged: 0 };
      results.forEach((res, i) => {
        if (res.status === 'fulfilled') next[statuses[i]] = res.value.total;
      });
      setCounts(next);
    });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, countsKey]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const [sort, sortDir] = sortChoice.split(':') as ['created_at' | 'rating', 'asc' | 'desc'];
        const res = await api.admin.reviews.list({
          page,
          pageSize: PAGE_SIZE,
          search: debouncedSearch || undefined,
          status: statusFilter === 'All' ? undefined : STATUS_PARAM[statusFilter],
          sort,
          sortDir,
        });
        if (cancelled) return;
        const mapped: Review[] = res.data.map((s) => ({
          id: s.id,
          customer: s.customer_name || 'Anonymous',
          product: s.product_name || '—',
          rating: s.rating,
          body: s.body ?? '',
          date: s.created_at ? s.created_at.split('T')[0] : '',
          status: (s.status.charAt(0).toUpperCase() + s.status.slice(1)) as ReviewStatus,
          adminReply: s.admin_reply || '',
        }));
        setReviews(mapped);
        setTotal(res.total);
      } catch (e) {
        console.error('Failed to load reviews:', e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, statusFilter, sortChoice, page]);

  /**
   * Approve/flag used to update `reviews` before the request even started
   * and only `console.error` on failure — a rejected moderation call left
   * the card reading "Approved" while the review's actual status, and
   * whether it is now visible on the storefront, never changed. Awaiting
   * first and setting state only on success means what's on screen is
   * always what the server has, matching every other moderation surface in
   * this panel (Appointments' confirm/cancel, Adjustments' submit).
   */
  async function setStatus(id: string, status: 'approved' | 'flagged') {
    setBusyId(id);
    setActionError('');
    try {
      await api.admin.reviews.moderate(id, { status });
      const label = status === 'approved' ? 'Approved' : 'Flagged';
      setReviews((prev) => prev.map((r) => (r.id === id ? { ...r, status: label } : r)));
      setCountsKey((k) => k + 1);
    } catch (e) {
      console.error(`Failed to ${status === 'approved' ? 'approve' : 'flag'} review:`, e);
      setActionError((e as Error)?.message ?? `Could not ${status} that review.`);
    } finally {
      setBusyId(null);
    }
  }

  const approve = (id: string) => void setStatus(id, 'approved');
  const flag = (id: string) => void setStatus(id, 'flagged');

  async function submitReply() {
    if (!replyTarget || !replyText.trim()) return;
    const id = replyTarget.id;
    const text = replyText;
    setReplySaving(true);
    setReplyError('');
    try {
      await api.admin.reviews.moderate(id, { admin_reply: text });
      setReviews((prev) => prev.map((r) => (r.id === id ? { ...r, adminReply: text } : r)));
      setReplyTarget(null);
      setReplyText('');
    } catch (e) {
      console.error('Failed to save reply:', e);
      // Left open on failure — closing it here would silently discard what
      // they typed along with the error that explains why it didn't save.
      setReplyError((e as Error)?.message ?? 'Could not save that reply.');
    } finally {
      setReplySaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-gray-900">Reviews Moderation</h2>
        <p className="mt-1 text-gray-500">Approve, flag, or reply to customer product reviews</p>
      </div>

      {/* Summary pills */}
      <div className="flex flex-wrap gap-3">
        {(['All', 'Pending', 'Approved', 'Flagged'] as const).map((s) => (
          <button
            key={s}
            onClick={() => {
              setStatusFilter(s);
              setPage(1);
            }}
            className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
              statusFilter === s
                ? 'bg-[#141776] text-white'
                : 'border border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
            }`}
          >
            {s}
            {counts ? ` (${counts[s]})` : ''}
          </button>
        ))}
        <select
          aria-label="Sort reviews"
          className="ml-auto h-9 rounded-md border px-2 text-sm"
          value={sortChoice}
          onChange={(e) => {
            setSortChoice(e.target.value as SortChoice);
            setPage(1);
          }}
        >
          <option value="created_at:desc">Newest first</option>
          <option value="created_at:asc">Oldest first</option>
          <option value="rating:desc">Highest rating</option>
          <option value="rating:asc">Lowest rating</option>
        </select>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input
            placeholder="Search..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-52 pl-9"
          />
        </div>
      </div>

      {actionError && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {actionError}
        </p>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <Card key={i}>
              <CardContent className="p-5">
                <div className="space-y-2">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {reviews.length === 0 && (
            <p className="py-10 text-center text-sm text-gray-500">No reviews match.</p>
          )}
          {reviews.map((review) => (
            <Card key={review.id}>
              <CardContent className="p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-medium">{review.customer}</span>
                      <span className="text-gray-400">·</span>
                      <span className="text-sm font-medium text-[#141776]">{review.product}</span>
                      <span className="text-gray-400">·</span>
                      <StarRating rating={review.rating} />
                      <span className="text-xs text-gray-400">{review.date}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_COLORS[review.status]}`}
                      >
                        {review.status}
                      </span>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-gray-700">{review.body}</p>
                    {review.adminReply && (
                      <div className="mt-3 rounded-r-lg border-l-4 border-blue-400 bg-blue-50 p-3">
                        <p className="mb-1 text-xs font-semibold text-blue-700">Admin Reply</p>
                        <p className="text-sm text-blue-800">{review.adminReply}</p>
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col gap-2">
                    {review.status !== 'Approved' && (
                      <Button
                        size="sm"
                        onClick={() => approve(review.id)}
                        disabled={busyId === review.id}
                        className="h-7 bg-green-600 px-2 text-xs hover:bg-green-700"
                      >
                        <Check className="mr-1 h-3 w-3" />
                        {busyId === review.id ? 'Approving…' : 'Approve'}
                      </Button>
                    )}
                    {review.status !== 'Flagged' && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => flag(review.id)}
                        disabled={busyId === review.id}
                        className="h-7 border-red-200 px-2 text-xs text-red-500 hover:bg-red-50"
                      >
                        <Flag className="mr-1 h-3 w-3" />
                        {busyId === review.id ? 'Flagging…' : 'Flag'}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setReplyTarget(review);
                        setReplyText(review.adminReply);
                        setReplyError('');
                      }}
                      className="h-7 px-2 text-xs"
                    >
                      <MessageSquare className="mr-1 h-3 w-3" />
                      Reply
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <Pager page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} disabled={loading} />

      {/* Reply dialog */}
      <Dialog
        open={!!replyTarget}
        onOpenChange={() => {
          setReplyTarget(null);
          setReplyError('');
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Reply to Review</DialogTitle>
            <DialogDescription>
              {replyTarget?.customer} — {replyTarget?.product}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {replyTarget && (
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="mb-1 flex items-center gap-2">
                  <StarRating rating={replyTarget.rating} />
                </div>
                <p className="text-sm italic text-gray-600">"{replyTarget.body}"</p>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Your Reply</label>
              <Textarea
                placeholder="Write a helpful response..."
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                rows={4}
              />
            </div>
            {replyError && (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {replyError}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  setReplyTarget(null);
                  setReplyError('');
                }}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void submitReply()}
                disabled={!replyText.trim() || replySaving}
                className="bg-[#141776] hover:bg-[#0f1258]"
              >
                {replySaving ? 'Saving…' : 'Post Reply'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
