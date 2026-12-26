import { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
} from '../lib/firestoreCompat';
import { ChevronRight, MapPin, MessageSquarePlus, Star, ThumbsUp, Trash2, X } from 'lucide-react';
import type { Product } from '../types';
import { db } from '../lib/firebase';
import {
  getDemoReviewsForProduct,
  loadHelpfulIds,
  loadSavedAddresses,
  loadUserReviews,
  saveHelpfulIds,
  saveUserReviews,
  TURKEY_CITIES,
  type ProductReview,
} from '../lib/accountData';

interface ExtendedProductReview extends ProductReview {
  fromFirestore?: boolean;
  approved?: boolean;
  adminReply?: string;
}

interface ProductReviewsTabProps {
  product: Product;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmailVerified?: boolean;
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
  currentUserEmailVerified = false,
  onNotify,
  onReviewsChanged,
}: ProductReviewsTabProps) {
  const isRizespor = product.category === 'Rizespor';
  const [userReviews, setUserReviews] = useState<ProductReview[]>(() => loadUserReviews());
  const [firestoreReviews, setFirestoreReviews] = useState<ExtendedProductReview[]>([]);
  const [helpfulIds, setHelpfulIds] = useState<Set<string>>(() => loadHelpfulIds());
  const [modalOpen, setModalOpen] = useState(false);
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'highest' | 'lowest' | 'helpful'>('newest');

  const [formOpen, setFormOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);
  const [authorName, setAuthorName] = useState(currentUserName || '');
  const [reviewerCity, setReviewerCity] = useState(() => {
    if (currentUserId) {
      const addresses = loadSavedAddresses(currentUserId);
      const defaultAddr = addresses.find((a) => a.isDefault) || addresses[0];
      if (defaultAddr?.city) return defaultAddr.city;
    }
    return 'İstanbul';
  });
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0] || '');
  const [comment, setComment] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setModalOpen(false);
    setStarFilter('all');
    setSortBy('newest');
    setFormOpen(false);
    setSelectedVariant(product.variants[0] || '');
  }, [product]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen]);

  useEffect(() => {
    let cancelled = false;
    async function loadRemoteReviews() {
      try {
        const approvedSnap = await getDocs(
          query(
            collection(db, 'reviews'),
            where('productId', '==', product.id),
            where('approved', '==', true),
            limit(50),
          ),
        );
        const byId = new Map<string, ExtendedProductReview>();
        const mapDoc = (id: string, data: Record<string, unknown>): ExtendedProductReview => {
          const rawDate = data.createdAt as { toDate?: () => Date } | undefined;
          const fallbackDateLabel = rawDate?.toDate
            ? new Intl.DateTimeFormat('tr-TR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              }).format(rawDate.toDate())
            : formatTodayTurkish();
          const storedDateLabel =
            typeof data.dateLabel === 'string' && data.dateLabel.trim()
              ? data.dateLabel.trim()
              : fallbackDateLabel;
          return {
            id,
            productId: String(data.productId || product.id),
            productTitle: String(data.productTitle || product.title),
            authorName: String(data.authorName || 'Müşteri'),
            city: data.city ? String(data.city) : undefined,
            rating: Number(data.rating) || 5,
            dateLabel: storedDateLabel,
            comment: String(data.comment || ''),
            helpfulCount:
              typeof data.helpfulCount === 'number' && Number.isFinite(data.helpfulCount)
                ? Math.max(0, Math.round(data.helpfulCount))
                : 0,
            variant: data.variant ? String(data.variant) : undefined,
            isDemo: false,
            userId: data.userId ? String(data.userId) : undefined,
            fromFirestore: true,
            approved: Boolean(data.approved),
            adminReply: data.adminReply ? String(data.adminReply) : '',
          };
        };
        approvedSnap.docs.forEach((d) => byId.set(d.id, mapDoc(d.id, d.data())));

        if (currentUserId && currentUserEmailVerified) {
          const ownSnap = await getDocs(
            query(
              collection(db, 'reviews'),
              where('userId', '==', currentUserId),
              where('productId', '==', product.id),
              limit(20),
            ),
          );
          ownSnap.docs.forEach((d) => byId.set(d.id, mapDoc(d.id, d.data())));
        }

        if (!cancelled) {
          setFirestoreReviews(Array.from(byId.values()));
        }
      } catch {
        if (!cancelled) setFirestoreReviews([]);
      }
    }
    loadRemoteReviews();
    return () => {
      cancelled = true;
    };
  }, [product.id, product.title, currentUserId, currentUserEmailVerified]);

  const demoReviews = useMemo(() => getDemoReviewsForProduct(product), [product]);
  const hasApprovedRemoteReviews = useMemo(
    () => firestoreReviews.some((r) => r.approved === true),
    [firestoreReviews],
  );
  const remoteSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const r of firestoreReviews) {
      set.add(`${r.authorName.trim().toLocaleLowerCase('tr-TR')}|${r.comment.trim()}`);
    }
    return set;
  }, [firestoreReviews]);
  const productUserReviews = useMemo<ExtendedProductReview[]>(
    () =>
      userReviews.filter(
        (r) =>
          r.productId === product.id &&
          !remoteSignatures.has(
            `${r.authorName.trim().toLocaleLowerCase('tr-TR')}|${r.comment.trim()}`,
          ),
      ),
    [userReviews, product.id, remoteSignatures],
  );
  const allReviews = useMemo<ExtendedProductReview[]>(
    () =>
      hasApprovedRemoteReviews
        ? [...firestoreReviews, ...productUserReviews]
        : [...firestoreReviews, ...productUserReviews, ...demoReviews],
    [hasApprovedRemoteReviews, firestoreReviews, productUserReviews, demoReviews],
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

  const featuredReview = allReviews[0] ?? null;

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

  async function handleSubmitReview(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const trimmedName = (authorName.trim() || currentUserName || 'Misafir Kullanıcı').slice(0, 80);
    const trimmedComment = comment.trim().slice(0, 1200);
    if (trimmedComment.length < 10) {
      setFormError('Lütfen en az 10 karakterlik bir değerlendirme yazın.');
      return;
    }

    if (currentUserId && currentUserEmailVerified && product.fromFirestore) {
      try {
        const todayLabel = formatTodayTurkish().slice(0, 40);
        const docRef = await addDoc(collection(db, 'reviews'), {
          productId: product.id,
          productTitle: product.title.slice(0, 120),
          userId: currentUserId,
          authorName: trimmedName.length >= 2 ? trimmedName : 'Üye',
          ...(reviewerCity ? { city: reviewerCity.slice(0, 60) } : {}),
          rating: Math.min(5, Math.max(1, Math.round(rating))),
          comment: trimmedComment,
          ...(selectedVariant ? { variant: selectedVariant.slice(0, 80) } : {}),
          dateLabel: todayLabel,
          helpfulCount: 0,
          approved: false,
          adminReply: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const newRemote: ExtendedProductReview = {
          id: docRef.id,
          productId: product.id,
          productTitle: product.title,
          authorName: trimmedName,
          city: reviewerCity || undefined,
          rating: Math.min(5, Math.max(1, Math.round(rating))),
          dateLabel: formatTodayTurkish(),
          comment: trimmedComment,
          helpfulCount: 0,
          variant: selectedVariant || undefined,
          isDemo: false,
          userId: currentUserId,
          fromFirestore: true,
          approved: false,
          adminReply: '',
        };
        setFirestoreReviews((prev) => [newRemote, ...prev]);
        setComment('');
        setRating(5);
        setFormOpen(false);
        onReviewsChanged?.();
        onNotify('Değerlendirmeniz yönetici onayına gönderildi.');
        return;
      } catch {
        setFormError('Yorum gönderilirken bir hata oluştu. Lütfen tekrar deneyin.');
        return;
      }
    }

    const newReview: ProductReview = {
      id: `usr-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      productId: product.id,
      productTitle: product.title,
      authorName: trimmedName.slice(0, 60),
      city: reviewerCity || undefined,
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

  async function handleDeleteOwnReview(review: ExtendedProductReview) {
    if (review.fromFirestore) {
      try {
        await deleteDoc(doc(db, 'reviews', review.id));
        setFirestoreReviews((prev) => prev.filter((r) => r.id !== review.id));
        onReviewsChanged?.();
        onNotify('Değerlendirmeniz silindi.');
      } catch {
        onNotify('Yorum silinemedi.');
      }
      return;
    }
    const next = userReviews.filter((r) => r.id !== review.id);
    setUserReviews(next);
    saveUserReviews(next);
    onReviewsChanged?.();
    onNotify('Değerlendirmeniz silindi.');
  }

  function renderReviewCard(review: ExtendedProductReview) {
    const isHelpful = helpfulIds.has(review.id);
    const totalHelpful = review.helpfulCount + (isHelpful ? 1 : 0);
    const initial = review.authorName.trim().charAt(0).toUpperCase() || 'M';
    const isOwn =
      !review.isDemo &&
      (!review.fromFirestore || (Boolean(currentUserId) && review.userId === currentUserId));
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
                {review.city && (
                  <span
                    title={`Sipariş ili: ${review.city}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F1F5F9] border border-[#E2E8F0] text-[11px] font-medium text-[#475569]"
                  >
                    <MapPin
                      className={`w-3 h-3 shrink-0 ${
                        isRizespor ? 'text-[#00703C] dark:text-[#6EE7B7]' : 'text-[#EA580C]'
                      }`}
                    />
                    <span>{review.city}</span>
                  </span>
                )}
                {isOwn && (
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                      isRizespor
                        ? 'bg-[#ECFDF5] dark:bg-[#00703C]/20 border-[#00703C]/30 text-[#006635] dark:text-[#86EFAC]'
                        : 'bg-[#FFF7ED] border-[#FED7AA] text-[#EA580C]'
                    }`}
                  >
                    {review.fromFirestore && review.approved === false
                      ? 'Onay Bekliyor'
                      : 'Sizin Yorumunuz'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-0.5">
                <div
                  className={`flex items-center gap-0.5 ${
                    isRizespor ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#EA580C]'
                  }`}
                >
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

          {isOwn && (
            <button
              type="button"
              onClick={() => handleDeleteOwnReview(review)}
              aria-label="Yorumu sil"
              className="inline-flex items-center gap-1 text-[11px] text-[#8C2F2F] hover:underline cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Sil
            </button>
          )}
        </div>

        <p className="text-sm text-[#334155] leading-relaxed">{review.comment}</p>

        {review.adminReply && (
          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-2.5 text-xs space-y-1">
            <p className="font-semibold text-[#0F172A]">Mağaza Yanıtı</p>
            <p className="text-[#475569] leading-relaxed">{review.adminReply}</p>
          </div>
        )}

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
                ? isRizespor
                  ? 'bg-[#ECFDF5] dark:bg-[#00703C]/20 border-[#00703C]/35 text-[#006635] dark:text-[#86EFAC]'
                  : 'bg-[#FFF7ED] border-[#FED7AA] text-[#EA580C]'
                : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <ThumbsUp className="w-3 h-3" />
            <span className="tabular-nums">Faydalı ({totalHelpful})</span>
          </button>
        </div>
      </article>
    );
  }

  const activeStars = hoverRating || rating;

  return (
    <div className="space-y-4">
      {/* Inline View: Only 1 Featured Review (Rating Summary hidden here) */}
      {featuredReview ? (
        <div className="border border-[#E2E8F0] rounded-xl overflow-hidden bg-[#FFFFFF]">
          {renderReviewCard(featuredReview)}
        </div>
      ) : (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center text-sm text-[#475569]">
          Henüz yorum yapılmamış.
        </div>
      )}

      {/* Action Bar to Open Modal with All Reviews & Rating Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <p className="text-xs text-[#64748B] tabular-nums">
          {stats.total > 1
            ? `${stats.total} yorumdan 1 tanesi gösteriliyor`
            : `${stats.total} değerlendirme`}
        </p>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
            isRizespor
              ? 'rizespor-btn-outline'
              : 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] hover:bg-[#EA580C] hover:text-[#FFFFFF]'
          }`}
        >
          <span>Tümü ({stats.total})</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Modal: Rating Summary, Review Form, Filters & All Reviews */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="all-reviews-modal-title"
          className="fixed inset-0 z-50 bg-[#0F172A]/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              className={
                isRizespor
                  ? 'rizespor-jersey-surface border-b border-white/15 shrink-0'
                  : 'flex items-center justify-between gap-3 px-5 sm:px-6 py-4 border-b border-[#E2E8F0] bg-[#FFF7ED]/70 dark:bg-[#242424] shrink-0'
              }
            >
              <div
                className={
                  isRizespor
                    ? 'rizespor-jersey-veil flex items-center justify-between gap-3 px-5 sm:px-6 py-4'
                    : 'contents'
                }
              >
                <div className="min-w-0">
                  <h3
                    id="all-reviews-modal-title"
                    className={`font-display text-base sm:text-lg font-semibold truncate ${
                      isRizespor ? 'text-white' : 'text-[#0F172A]'
                    }`}
                  >
                    Müşteri Yorumları ve Puanlama
                  </h3>
                  <p
                    className={`text-xs truncate mt-0.5 ${
                      isRizespor ? 'text-white/80' : 'text-[#475569]'
                    }`}
                  >
                    {product.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Pencereyi kapat"
                  className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                    isRizespor
                      ? 'border-white/30 bg-white/12 text-white hover:bg-white/22'
                      : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1]'
                  }`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Modal Scrollable Content */}
            <div className="overflow-y-auto p-5 sm:p-6 space-y-6">
              {/* Rating Summary + Write Review CTA */}
              <div className="flex flex-col md:flex-row md:items-center gap-5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
                <div className="shrink-0 flex flex-col items-center md:items-start text-center md:text-left gap-1.5">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-4xl font-bold tabular-nums text-[#0F172A]">
                      {stats.avg.toFixed(1).replace('.', ',')}
                    </span>
                    <span className="text-sm text-[#64748B]">/ 5</span>
                  </div>
                  <div
                    className={`flex items-center gap-0.5 ${
                      isRizespor ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#EA580C]'
                    }`}
                    aria-label={`Ortalama puan ${stats.avg.toFixed(1)}`}
                  >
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
                <div className="flex-1 min-w-0 space-y-1.5">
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
                          <Star
                            className={`w-3 h-3 ${
                              isRizespor
                                ? 'fill-[#D97706] text-[#D97706] dark:fill-[#FBBF24] dark:text-[#FBBF24]'
                                : 'fill-[#EA580C] text-[#EA580C]'
                            }`}
                          />
                        </span>
                        <span className="flex-1 h-2 rounded-full bg-[#E2E8F0] overflow-hidden">
                          <span
                            className={`block h-full rounded-full transition-all ${
                              isRizespor
                                ? isSelected
                                  ? 'bg-[#00703C]'
                                  : 'bg-gradient-to-r from-[#00703C] to-[#004B9B]'
                                : isSelected
                                  ? 'bg-[#EA580C]'
                                  : 'bg-[#EA580C]/80 group-hover:bg-[#EA580C]'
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

                <div className="shrink-0 flex md:justify-end">
                  <button
                    type="button"
                    onClick={() => setFormOpen((prev) => !prev)}
                    className="btn-primary w-full md:w-auto px-4 py-2.5 text-xs sm:text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
                  >
                    <MessageSquarePlus className="w-4 h-4 shrink-0" />
                    <span>{formOpen ? 'Formu Kapat' : 'Değerlendirme Yaz'}</span>
                  </button>
                </div>
              </div>

              {/* Interactive Review Form */}
              {formOpen && (
                <form
                  onSubmit={handleSubmitReview}
                  className={`rounded-xl border p-5 space-y-4 ${
                    isRizespor
                      ? 'border-[#00703C]/35 bg-[#ECFDF5] dark:bg-[#14251F]'
                      : 'border-[#FED7AA] bg-[#FFF7ED]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-base font-semibold text-[#0F172A]">
                      Ürün Değerlendirmeniz
                    </h4>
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
                                ? isRizespor
                                  ? 'fill-[#00703C] text-[#00703C] dark:fill-[#4ADE80] dark:text-[#4ADE80]'
                                  : 'fill-[#EA580C] text-[#EA580C]'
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

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Görünecek Adınız
                      </label>
                      <input
                        type="text"
                        value={authorName}
                        onChange={(e) => setAuthorName(e.target.value)}
                        placeholder="Örn: Ahmet K."
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Sipariş İli
                      </label>
                      <select
                        value={reviewerCity}
                        onChange={(e) => setReviewerCity(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      >
                        {TURKEY_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                    {product.variants.length > 0 && (
                      <div>
                        <label className="block text-xs font-medium text-[#0F172A] mb-1">
                          Aldığınız Seçenek
                        </label>
                        <select
                          value={selectedVariant}
                          onChange={(e) => setSelectedVariant(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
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
                      className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] resize-none focus:outline-none focus:border-[#EA580C]"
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
                        ? isRizespor
                          ? 'bg-[#ECFDF5] dark:bg-[#00703C]/25 border-[#00703C] text-[#006635] dark:text-[#86EFAC]'
                          : 'bg-[#FFF7ED] border-[#EA580C] text-[#EA580C]'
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
                          ? isRizespor
                            ? 'bg-[#ECFDF5] dark:bg-[#00703C]/25 border-[#00703C] text-[#006635] dark:text-[#86EFAC]'
                            : 'bg-[#FFF7ED] border-[#EA580C] text-[#EA580C]'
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
                  className={`px-3 py-1.5 rounded-lg text-xs bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] cursor-pointer focus:outline-none ${
                    isRizespor ? 'focus:border-[#00703C]' : 'focus:border-[#EA580C]'
                  }`}
                >
                  <option value="newest">En Yeni Yorumlar</option>
                  <option value="helpful">En Faydalı</option>
                  <option value="highest">En Yüksek Puan</option>
                  <option value="lowest">En Düşük Puan</option>
                </select>
              </div>

              {/* All Reviews List */}
              {displayedReviews.length === 0 ? (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-8 text-center text-sm text-[#475569]">
                  Bu puana ait yorum bulunamadı.
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden bg-[#FFFFFF]">
                  {displayedReviews.map((review) => renderReviewCard(review))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
