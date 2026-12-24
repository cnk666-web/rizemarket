import { useMemo, useState } from 'react';
import { MessageSquarePlus, Star, ThumbsUp, Trash2 } from 'lucide-react';
import type { Product } from '../types';
import {
  getDemoReviewsForProduct,
  loadHelpfulIds,
  loadUserReviews,
  saveHelpfulIds,
  saveUserReviews,
  type ProductReview,
} from '../lib/accountData';

interface ProductReviewsTabProps {
  product: Product;
  currentUserId?: string;
  currentUserName?: string;
  onNotify: (msg: string) => void;
  onReviewsChanged?: () => void;
}

function formatTodayTurkish(): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date());
  } catch {
    return 'Bugün';
  }
}

export function ProductReviewsTab({
  product,
  currentUserId,
  currentUserName,
  onNotify,
  onReviewsChanged,
}: ProductReviewsTabProps) {
  const [userReviews, setUserReviews] = useState<ProductReview[]>(() => loadUserReviews());
  const [helpfulIds, setHelpfulIds] = useState<Set<string>>(() => loadHelpfulIds());
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'lowest' | 'helpful'>('newest');

  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [authorName, setAuthorName] = useState(currentUserName || '');
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0] || '');
  const [comment, setComment] = useState('');
  const [formError, setFormError] = useState('');

  const demoReviews = useMemo(() => getDemoReviewsForProduct(product), [product]);
  const productUserReviews = useMemo(
    () => userReviews.filter((r) => r.productId === product.id),
    [userReviews, product.id],
  );
  const allReviews = useMemo(
    () => [...productUserReviews, ...demoReviews],
    [productUserReviews, demoReviews],
  );

  const stats = useMemo(() => {
    const total = allReviews.length;
    if (total === 0) {
      return { avg: 0, total: 0, counts: [0, 0, 0, 0, 0] };
    }
    const counts = [0, 0, 0, 0, 0]; // index 0 = 5 star, ..., index 4 = 1 star
    let sum = 0;
    for (const r of allReviews) {
      const clamped = Math.min(5, Math.max(1, Math.round(r.rating)));
      sum += clamped;
      counts[5 - clamped] += 1;
    }
    return { avg: sum / total, total, counts };
  }, [allReviews]);

  const displayedReviews = useMemo(() => {
    const filtered =
      starFilter === 'all'
        ? allReviews
        : allReviews.filter((r) => Math.round(r.rating) === starFilter);

    const list = [...filtered];
    if (sortBy === 'highest') {
      list.sort((a, b) => b.rating - a.rating);
    } else if (sortBy === 'lowest') {
      list.sort((a, b) => a.rating - b.rating);
    } else if (sortBy === 'helpful') {
      list.sort(
        (a, b) =>
          b.helpfulCount +
          (helpfulIds.has(b.id) ? 1 : 0) -
          (a.helpfulCount + (helpfulIds.has(a.id) ? 1 : 0)),
      );
    }
    return list;
  }, [allReviews, starFilter, sortBy, helpfulIds]);

  function handleToggleHelpful(reviewId: string) {
    setHelpfulIds((prev) => {
      const next = new Set(prev);
      if (next.has(reviewId)) {
        next.delete(reviewId);
      } else {
        next.add(reviewId);
      }
      saveHelpfulIds(next);
      return next;
    });
  }

  function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const trimmedName = authorName.trim() || currentUserName || 'Misafir Kullanıcı';
    const trimmedComment = comment.trim();
    if (trimmedComment.length < 10) {
      setFormError('Lütfen en az 10 karakterlik bir değerlendirme yazın.');
      return;
    }

    const newReview: ProductReview = {
      id: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      productId: product.id,
      productTitle: product.title,
      authorName: trimmedName.slice(0, 60),
      rating,
      dateLabel: formatTodayTurkish(),
      comment: trimmedComment.slice(0, 800),
      helpfulCount: 0,
      variant: selectedVariant || undefined,
      isDemo: false,
      userId: currentUserId,
    };

    const next = [newReview, ...userReviews];
    setUserReviews(next);
    saveUserReviews(next);
    setComment('');
    setRating(5);
    setFormOpen(false);
    onReviewsChanged?.();
    onNotify('Değerlendirmeniz eklendi.');
  }

  function handleDeleteOwnReview(reviewId: string) {
    const next = userReviews.filter((r) => r.id !== reviewId);
    setUserReviews(next);
    saveUserReviews(next);
    onReviewsChanged?.();
    onNotify('Değerlendirmeniz silindi.');
  }

  const activeStars = hoverRating || rating;

  return (
    <div className="space-y-6">
      {/* Rating Summary + Write Review CTA */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
        <div className="md:col-span-3 flex flex-col items-center md:items-start text-center md:text-left gap-1.5">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-4xl font-bold tabular-nums text-[#0F172A]">
              {stats.avg.toFixed(1).replace('.', ',')}
            </span>
            <span className="text-sm text-[#64748B]">/ 5</span>
          </div>
          <div className="flex items-center gap-0.5 text-[#1D4ED8]" aria-label={`Ortalama puan ${stats.avg.toFixed(1)}`}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`w-4 h-4 ${
                  star <= Math.round(stats.avg) ? 'fill-current' : 'text-[#CBD5E1]'
                }`}
              />
            ))}
          </div>
          <p className="text-xs text-[#475569] tabular-nums">{stats.total} değerlendirme</p>
        </div>

        {/* 5-to-1 Star Distribution Bars */}
        <div className="md:col-span-6 space-y-1.5">
          {[5, 4, 3, 2, 1].map((star, idx) => {
            const count = stats.counts[idx];
            const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
            const isSelected = starFilter === star;
            return (
              <button
                key={star}
                type="button"
                onClick={() => setStarFilter(isSelected ? 'all' : star)}
                className="w-full flex items-center gap-2.5 text-xs cursor-pointer group"
              >
                <span className="inline-flex items-center gap-1 w-9 shrink-0 font-medium tabular-nums text-[#0F172A]">
                  {star}
                  <Star className="w-3 h-3 fill-[#1D4ED8] text-[#1D4ED8]" />
                </span>
                <span className="flex-1 h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                  <span
                    className={`block h-full rounded-full transition-all ${
                      isSelected ? 'bg-[#1D4ED8]' : 'bg-[#1D4ED8]/80 group-hover:bg-[#1D4ED8]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </span>
                <span className="w-7 text-right tabular-nums text-[#64748B] shrink-0">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="md:col-span-3 flex md:justify-end">
          <button
            type="button"
            onClick={() => setFormOpen((prev) => !prev)}
            className="btn-primary w-full md:w-auto px-5 py-2.5 text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>{formOpen ? 'Formu Kapat' : 'Değerlendirme Yaz'}</span>
          </button>
        </div>
      </div>

      {/* Interactive Review Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmitReview}
          className="rounded-xl border border-[#DBEAFE] bg-[#EFF6FF] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-[#0F172A]">
              Ürün Değerlendirmeniz
            </h3>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(0)}
                  onClick={() => setRating(star)}
                  aria-label={`${star} yıldız`}
                  className="p-0.5 cursor-pointer"
                >
                  <Star
                    className={`w-6 h-6 transition-colors ${
                      star <= activeStars
                        ? 'fill-[#1D4ED8] text-[#1D4ED8]'
                        : 'text-[#94A3B8]'
                    }`}
                  />
                </button>
              ))}
              <span className="ml-2 text-xs font-semibold tabular-nums text-[#0F172A]">
                {rating}/5
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Görünecek Adınız
              </label>
              <input
                type="text"
                value={authorName}
                onChange={(e) => setAuthorName(e.target.value)}
                placeholder="Örn: Ahmet K."
                className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            {product.variants.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Aldığınız Seçenek
                </label>
                <select
                  value={selectedVariant}
                  onChange={(e) => setSelectedVariant(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
                >
                  {product.variants.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">
              Yorumunuz
            </label>
            <textarea
              rows={3}
              required
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Ürünün tadı, tazeliği ve paketlemesi hakkındaki deneyiminizi paylaşın..."
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] resize-none focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          {formError && <p className="text-xs text-[#8C2F2F]">{formError}</p>}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="btn-secondary px-4 py-2 text-xs"
            >
              Vazgeç
            </button>
            <button type="submit" className="btn-primary px-5 py-2 text-xs">
              Yorumu Yayınla
            </button>
          </div>
        </form>
      )}

      {/* Filter & Sort Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setStarFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
              starFilter === 'all'
                ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            Tümü ({stats.total})
          </button>
          {[5, 4, 3].map((star) => (
            <button
              key={star}
              type="button"
              onClick={() => setStarFilter(starFilter === star ? 'all' : star)}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                starFilter === star
                  ? 'bg-[#EFF6FF] border-[#1D4ED8] text-[#1D4ED8]'
                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <span>{star}</span>
              <Star className="w-3 h-3 fill-current" />
            </button>
          ))}
        </div>

        <select
          aria-label="Yorum sıralaması"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="px-3 py-1.5 rounded-lg text-xs bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] cursor-pointer focus:outline-none focus:border-[#1D4ED8]"
        >
          <option value="newest">En Yeni Yorumlar</option>
          <option value="helpful">En Faydalı</option>
          <option value="highest">En Yüksek Puan</option>
          <option value="lowest">En Düşük Puan</option>
        </select>
      </div>

      {/* Reviews List */}
      {displayedReviews.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-8 text-center text-sm text-[#475569]">
          Bu puana ait yorum bulunamadı.
        </div>
      ) : (
        <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden bg-[#FFFFFF]">
          {displayedReviews.map((review) => {
            const isHelpful = helpfulIds.has(review.id);
            const totalHelpful = review.helpfulCount + (isHelpful ? 1 : 0);
            const initial = review.authorName.trim().charAt(0).toUpperCase() || 'M';
            return (
              <article key={review.id} className="p-4 sm:p-5 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="w-8 h-8 rounded-full bg-[#F1F5F9] border border-[#E2E8F0] text-xs font-semibold text-[#0F172A] flex items-center justify-center shrink-0"
                    >
                      {initial}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#0F172A]">
                          {review.authorName}
                        </span>
                        {!review.isDemo && (
                          <span className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#DBEAFE] text-[10px] font-semibold text-[#1D4ED8]">
                            Sizin Yorumunuz
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <div className="flex items-center gap-0.5 text-[#1D4ED8]">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${
                                star <= review.rating ? 'fill-current' : 'text-[#CBD5E1]'
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] text-[#64748B]">{review.dateLabel}</span>
                      </div>
                    </div>
                  </div>

                  {!review.isDemo && (
                    <button
                      type="button"
                      onClick={() => handleDeleteOwnReview(review.id)}
                      aria-label="Yorumu sil"
                      className="inline-flex items-center gap-1 text-[11px] text-[#8C2F2F] hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Sil
                    </button>
                  )}
                </div>

                <p className="text-sm text-[#334155] leading-relaxed">{review.comment}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {review.variant ? (
                    <span className="text-[11px] text-[#64748B]">
                      Seçenek: <strong className="font-medium text-[#475569]">{review.variant}</strong>
                    </span>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    onClick={() => handleToggleHelpful(review.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                      isHelpful
                        ? 'bg-[#EFF6FF] border-[#DBEAFE] text-[#1D4ED8]'
                        : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <ThumbsUp className="w-3 h-3" />
                    <span className="tabular-nums">Faydalı ({totalHelpful})</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
