import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '../../lib/authClient';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from '../../lib/firestoreCompat';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Database,
  Loader2,
  MessageSquareReply,
  Pencil,
  RefreshCw,
  Search,
  Star,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import {
  checkReviewCustomerSeedStatus,
  syncAllReviewsAndCustomersToFirestore,
  type ReviewSeedStatus,
} from '../../lib/reviewSeedSync';
import type { AdminRole, Product, ReviewRecord } from '../../types';
import { AdminPaginationBar } from './AdminPaginationBar';

interface AdminReviewsPanelProps {
  user: User;
  products?: Product[];
  adminRole?: AdminRole;
  onPendingCountChange?: (count: number) => void;
  onCatalogChanged?: () => Promise<void>;
  onSeedCompleted?: () => void;
}

export function AdminReviewsPanel({
  user,
  products = [],
  adminRole = 'super_admin',
  onPendingCountChange,
  onCatalogChanged,
  onSeedCompleted,
}: AdminReviewsPanelProps) {
  const canSyncSeed = adminRole === 'super_admin';
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved'>('all');
  const [starFilter, setStarFilter] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [openReplyId, setOpenReplyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    authorName: string;
    city: string;
    rating: number;
    comment: string;
    variant: string;
    dateLabel: string;
    helpfulCount: number;
    approved: boolean;
    adminReply: string;
  } | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seedStatus, setSeedStatus] = useState<ReviewSeedStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const productsRef = useRef(products);
  productsRef.current = products;

  const loadReviews = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(
        query(collection(db, 'reviews'), orderBy('createdAt', 'desc'), limit(600)),
      );
      const list: ReviewRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          productId: String(data.productId ?? ''),
          productTitle: String(data.productTitle ?? ''),
          userId: String(data.userId ?? ''),
          authorName: String(data.authorName ?? 'Müşteri'),
          city: data.city ? String(data.city) : undefined,
          rating: Number(data.rating ?? 5),
          comment: String(data.comment ?? ''),
          variant: data.variant ? String(data.variant) : undefined,
          dateLabel: data.dateLabel ? String(data.dateLabel) : undefined,
          helpfulCount:
            typeof data.helpfulCount === 'number' && Number.isFinite(data.helpfulCount)
              ? Math.max(0, Math.round(data.helpfulCount))
              : 0,
          approved: data.approved === true,
          adminReply: String(data.adminReply ?? ''),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
      });
      setReviews(list);
      const drafts: Record<string, string> = {};
      for (const r of list) drafts[r.id] = r.adminReply;
      setReplyDrafts(drafts);
      onPendingCountChange?.(list.filter((r) => !r.approved).length);

      if (canSyncSeed) {
        try {
          const status = await checkReviewCustomerSeedStatus(productsRef.current);
          setSeedStatus(status);
        } catch {
          setSeedStatus(null);
        }
      }
    } catch (err) {
      setErrorMsg('Yorumlar yüklenirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'reviews');
      } catch {
        // Surfaced inline
      }
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange, canSyncSeed]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 4500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const handleSyncAll = async () => {
    if (!canSyncSeed || syncing) return;
    setSyncing(true);
    setErrorMsg('');
    setFeedback('');
    setSyncProgress('Başlatılıyor…');
    try {
      const result = await syncAllReviewsAndCustomersToFirestore(user, products, {
        canSeedProducts: adminRole === 'super_admin',
        onCatalogSeeded: onCatalogChanged,
        onProgress: setSyncProgress,
      });
      await loadReviews();
      onSeedCompleted?.();
      setFeedback(
        result.reviewsCreated === 0 && result.usersCreated === 0
          ? 'Tüm yorumlar ve müşteri profilleri zaten veritabanında güncel.'
          : `${result.usersCreated} müşteri hesabı ve ${result.reviewsCreated} yorum${
              result.productsCreated > 0 ? ` (${result.productsCreated} ürünle birlikte)` : ''
            } sisteme işlendi.`,
      );
    } catch (err) {
      let detail = '';
      if (err instanceof Error && err.message) {
        try {
          const parsed = JSON.parse(err.message) as { path?: string; error?: string };
          if (parsed.path || parsed.error) {
            detail = ` (${parsed.path ?? ''}${parsed.path && parsed.error ? ': ' : ''}${parsed.error ?? ''})`;
          }
        } catch {
          detail = ` (${err.message})`;
        }
      }
      setErrorMsg(`Yorum ve müşteri aktarımı sırasında bir hata oluştu${detail}`);
    } finally {
      setSyncing(false);
      setSyncProgress('');
    }
  };

  const pendingCount = useMemo(() => reviews.filter((r) => !r.approved).length, [reviews]);
  const approvedCount = reviews.length - pendingCount;
  const averageRating = useMemo(() => {
    if (reviews.length === 0) return 0;
    return reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length;
  }, [reviews]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return reviews.filter((r) => {
      if (filter === 'pending' && r.approved) return false;
      if (filter === 'approved' && !r.approved) return false;
      if (starFilter !== 'all' && Math.round(r.rating) !== starFilter) return false;
      if (!q) return true;
      return `${r.authorName} ${r.productTitle} ${r.city ?? ''} ${r.variant ?? ''} ${r.comment} ${r.adminReply}`
        .toLocaleLowerCase('tr-TR')
        .includes(q);
    });
  }, [reviews, filter, starFilter, searchQuery]);

  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleUpdate = async (review: ReviewRecord, approved: boolean, reply?: string) => {
    setSavingId(review.id);
    setErrorMsg('');
    try {
      const nextReply = (reply ?? replyDrafts[review.id] ?? '').trim().slice(0, 800);
      await updateDoc(doc(db, 'reviews', review.id), {
        approved,
        adminReply: nextReply,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(user, {
        action: approved ? 'review_approved' : 'review_hidden',
        targetType: 'review',
        targetId: review.id,
        summary: `${review.productTitle} yorumu ${approved ? 'yayınlandı' : 'gizlendi'}.`,
      });
      setReviews((prev) => {
        const next = prev.map((r) =>
          r.id === review.id ? { ...r, approved, adminReply: nextReply } : r,
        );
        onPendingCountChange?.(next.filter((r) => !r.approved).length);
        return next;
      });
      if (reply !== undefined) setOpenReplyId(null);
      setFeedback('Yorum güncellendi.');
    } catch {
      setErrorMsg('Yorum güncellenemedi.');
    } finally {
      setSavingId(null);
    }
  };

  const openEdit = (review: ReviewRecord) => {
    setOpenReplyId(null);
    setConfirmDeleteId(null);
    setErrorMsg('');
    if (editingId === review.id) {
      setEditingId(null);
      setEditDraft(null);
      return;
    }
    setEditingId(review.id);
    setEditDraft({
      authorName: review.authorName,
      city: review.city ?? '',
      rating: Math.min(5, Math.max(1, Math.round(review.rating || 5))),
      comment: review.comment,
      variant: review.variant ?? '',
      dateLabel: review.dateLabel ?? '',
      helpfulCount:
        typeof review.helpfulCount === 'number' && Number.isFinite(review.helpfulCount)
          ? Math.max(0, Math.round(review.helpfulCount))
          : 0,
      approved: review.approved,
      adminReply: review.adminReply ?? '',
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
  };

  const handleSaveEdit = async (review: ReviewRecord) => {
    if (!editDraft) return;
    const cleanAuthor = editDraft.authorName.trim().slice(0, 80);
    const cleanComment = editDraft.comment.trim().slice(0, 1200);
    if (cleanAuthor.length < 2) {
      setErrorMsg('Müşteri adı en az 2 karakter olmalıdır.');
      return;
    }
    if (cleanComment.length < 5) {
      setErrorMsg('Yorum metni en az 5 karakter olmalıdır.');
      return;
    }
    const cleanCity = editDraft.city.trim().slice(0, 60);
    const cleanVariant = editDraft.variant.trim().slice(0, 80);
    const cleanDateLabel = editDraft.dateLabel.trim().slice(0, 40);
    const cleanReply = editDraft.adminReply.trim().slice(0, 800);
    const cleanRating = Math.min(5, Math.max(1, Math.round(Number(editDraft.rating) || 5)));
    const cleanHelpful = Math.max(0, Math.min(100000, Math.round(Number(editDraft.helpfulCount) || 0)));

    setSavingId(review.id);
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'reviews', review.id), {
        authorName: cleanAuthor,
        city: cleanCity,
        rating: cleanRating,
        comment: cleanComment,
        variant: cleanVariant,
        dateLabel: cleanDateLabel,
        helpfulCount: cleanHelpful,
        approved: editDraft.approved,
        adminReply: cleanReply,
        updatedAt: serverTimestamp(),
      });
      try {
        await logAdminAction(user, {
          action: 'review_edited',
          targetType: 'review',
          targetId: review.id,
          summary: `${review.productTitle} yorumu (${cleanAuthor}) düzenlendi.`,
        });
      } catch {
        // Non-blocking audit log write
      }
      setReviews((prev) => {
        const next = prev.map((r) =>
          r.id === review.id
            ? {
                ...r,
                authorName: cleanAuthor,
                city: cleanCity || undefined,
                rating: cleanRating,
                comment: cleanComment,
                variant: cleanVariant || undefined,
                dateLabel: cleanDateLabel || undefined,
                helpfulCount: cleanHelpful,
                approved: editDraft.approved,
                adminReply: cleanReply,
              }
            : r,
        );
        onPendingCountChange?.(next.filter((r) => !r.approved).length);
        return next;
      });
      setReplyDrafts((prev) => ({ ...prev, [review.id]: cleanReply }));
      setEditingId(null);
      setEditDraft(null);
      setFeedback('Yorum değişiklikleri kaydedildi.');
    } catch (err) {
      let detail = '';
      try {
        handleFirestoreError(err, OperationType.UPDATE, `reviews/${review.id}`);
      } catch (wrapped) {
        if (wrapped instanceof Error && wrapped.message) {
          try {
            const parsed = JSON.parse(wrapped.message) as { path?: string; error?: string };
            if (parsed.path || parsed.error) {
              detail = ` (${parsed.path ?? ''}${parsed.path && parsed.error ? ': ' : ''}${parsed.error ?? ''})`;
            }
          } catch {
            detail = ` (${wrapped.message})`;
          }
        }
      }
      setErrorMsg(`Yorum kaydedilemedi${detail}`);
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (review: ReviewRecord) => {
    setErrorMsg('');
    try {
      await deleteDoc(doc(db, 'reviews', review.id));
      await logAdminAction(user, {
        action: 'review_deleted',
        targetType: 'review',
        targetId: review.id,
        summary: `${review.productTitle} yorumu silindi.`,
      });
      setConfirmDeleteId(null);
      setReviews((prev) => {
        const next = prev.filter((r) => r.id !== review.id);
        onPendingCountChange?.(next.filter((r) => !r.approved).length);
        return next;
      });
      setFeedback('Yorum silindi.');
    } catch {
      setErrorMsg('Yorum silinemedi.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Sync Banner if missing demo reviews or customers */}
      {canSyncSeed && seedStatus && !seedStatus.isSynced && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[#FED7AA] bg-[#FFF7ED] px-5 py-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F172A]">
              Sistemde veritabanına işlenmemiş yorum ve müşteriler var
            </p>
            <p className="text-xs text-[#475569] tabular-nums">
              {seedStatus.missingUsers > 0 ? `${seedStatus.missingUsers} müşteri hesabı` : ''}
              {seedStatus.missingUsers > 0 && seedStatus.missingReviews > 0 ? ' ve ' : ''}
              {seedStatus.missingReviews > 0 ? `${seedStatus.missingReviews} ürün yorumu` : ''}{' '}
              gerçek kayıt olarak veritabanına aktarılabilir.
              {syncProgress ? ` (${syncProgress})` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncAll()}
            className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            {syncing ? 'İşleniyor…' : 'Tümünü Sisteme İşle'}
          </button>
        </div>
      )}

      {/* Compact Filter, Search & Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
            {[
              { key: 'all', label: `Tümü (${reviews.length})` },
              { key: 'approved', label: `Yayında (${approvedCount})` },
              { key: 'pending', label: `Bekleyen (${pendingCount})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setFilter(tab.key as 'all' | 'pending' | 'approved');
                  setPage(1);
                }}
                className={`h-8 px-3 rounded-lg text-xs font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                  filter === tab.key
                    ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Puan filtresi"
            value={String(starFilter)}
            onChange={(e) => {
              const v = e.target.value;
              setStarFilter(v === 'all' ? 'all' : Number(v));
              setPage(1);
            }}
            className="h-9 px-2.5 text-xs rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] cursor-pointer"
          >
            <option value="all">Tüm Puanlar</option>
            <option value="5">5 Yıldız</option>
            <option value="4">4 Yıldız</option>
            <option value="3">3 Yıldız</option>
            <option value="2">2 Yıldız</option>
            <option value="1">1 Yıldız</option>
          </select>

          {reviews.length > 0 && (
            <span className="inline-flex items-center gap-1 text-xs text-[#475569] tabular-nums px-1">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              <strong className="text-[#0F172A]">
                {averageRating.toFixed(1).replace('.', ',')}
              </strong>
              <span>ort.</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Müşteri, ürün, şehir veya yorum ara…"
              className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadReviews()}
            className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-600 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-emerald-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Lightweight Scannable Review List */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="h-4 w-4 animate-spin" /> Yorumlar yükleniyor…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-[#0F172A]">Bu filtrede yorum bulunmuyor</p>
            <p className="text-xs text-[#64748B]">
              Yeni müşteri değerlendirmeleri geldiğinde burada listelenir.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {paginated.map((r) => {
              const isReplyOpen = openReplyId === r.id;
              const isEditing = editingId === r.id && editDraft !== null;
              const dateDisplay =
                r.dateLabel || (r.createdAt ? r.createdAt.toLocaleDateString('tr-TR') : '');
              return (
                <div key={r.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap text-xs">
                        <span className="font-semibold text-[#0F172A]">{r.authorName}</span>
                        {r.city && <span className="text-[#64748B]">· {r.city}</span>}
                        <span className="inline-flex items-center gap-0.5 text-amber-500">
                          {Array.from({ length: r.rating }).map((_, idx) => (
                            <Star key={idx} className="h-3 w-3 fill-current" />
                          ))}
                        </span>
                        <span
                          className={`font-medium ${
                            r.approved ? 'text-[#16A34A]' : 'text-[#EA580C]'
                          }`}
                        >
                          · {r.approved ? 'Yayında' : 'Onay Bekliyor'}
                        </span>
                        {typeof r.helpfulCount === 'number' && r.helpfulCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-[#64748B] tabular-nums">
                            · <ThumbsUp className="h-3 w-3" /> {r.helpfulCount}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-[#64748B]">
                        <span className="font-medium text-[#334155]">{r.productTitle}</span>
                        {r.variant ? ` · ${r.variant}` : ''}
                        {dateDisplay ? ` · ${dateDisplay}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {r.approved ? (
                        <button
                          type="button"
                          disabled={savingId === r.id}
                          onClick={() => void handleUpdate(r, false)}
                          className="h-8 px-3 inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
                        >
                          <X className="h-3.5 w-3.5" /> Gizle
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={savingId === r.id}
                          onClick={() => void handleUpdate(r, true)}
                          className="h-8 px-3 inline-flex items-center gap-1 rounded-lg bg-[#16A34A] text-white text-xs font-medium hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                        >
                          <Check className="h-3.5 w-3.5" /> Onayla
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => openEdit(r)}
                        className={`h-8 px-3 inline-flex items-center gap-1 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
                          isEditing
                            ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C]'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:text-[#EA580C] hover:border-[#FED7AA]'
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {isEditing ? 'Kapat' : 'Düzenle'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) cancelEdit();
                          setOpenReplyId(isReplyOpen ? null : r.id);
                        }}
                        className="h-8 px-3 inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#334155] hover:text-[#EA580C] hover:border-[#FED7AA] cursor-pointer whitespace-nowrap"
                      >
                        <MessageSquareReply className="h-3.5 w-3.5" />
                        {r.adminReply ? 'Yanıtı Düzenle' : 'Yanıtla'}
                      </button>

                      {confirmDeleteId === r.id ? (
                        <span className="inline-flex items-center gap-1 ml-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(r)}
                            className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-xs font-medium cursor-pointer"
                          >
                            Sil
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded-lg border border-[#CBD5E1] text-xs text-[#64748B] cursor-pointer"
                          >
                            Vazgeç
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(r.id)}
                          aria-label="Yorumu sil"
                          className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#64748B] hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && editDraft ? (
                    <div className="rounded-xl border border-[#FED7AA] bg-[#FFFBF5] p-4 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-[#475569]">Müşteri Adı</span>
                          <input
                            type="text"
                            value={editDraft.authorName}
                            maxLength={80}
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, authorName: e.target.value } : prev,
                              )
                            }
                            className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-[#475569]">Şehir</span>
                          <input
                            type="text"
                            value={editDraft.city}
                            maxLength={60}
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, city: e.target.value } : prev,
                              )
                            }
                            className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-[#475569]">Varyant / Paket</span>
                          <input
                            type="text"
                            value={editDraft.variant}
                            maxLength={80}
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, variant: e.target.value } : prev,
                              )
                            }
                            className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[11px] font-medium text-[#475569]">Tarih Etiketi</span>
                          <input
                            type="text"
                            value={editDraft.dateLabel}
                            maxLength={40}
                            placeholder="Örn: 2 hafta önce"
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, dateLabel: e.target.value } : prev,
                              )
                            }
                            className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="space-y-1">
                          <span className="block text-[11px] font-medium text-[#475569]">Puan</span>
                          <div className="inline-flex items-center gap-1 h-9">
                            {[1, 2, 3, 4, 5].map((starVal) => (
                              <button
                                key={starVal}
                                type="button"
                                aria-label={`${starVal} yıldız`}
                                onClick={() =>
                                  setEditDraft((prev) =>
                                    prev ? { ...prev, rating: starVal } : prev,
                                  )
                                }
                                className="p-0.5 cursor-pointer"
                              >
                                <Star
                                  className={`h-4 w-4 ${
                                    starVal <= editDraft.rating
                                      ? 'fill-amber-400 text-amber-400'
                                      : 'text-[#CBD5E1]'
                                  }`}
                                />
                              </button>
                            ))}
                          </div>
                        </div>

                        <label className="space-y-1 w-28">
                          <span className="text-[11px] font-medium text-[#475569]">Faydalı</span>
                          <input
                            type="number"
                            min={0}
                            max={100000}
                            value={editDraft.helpfulCount}
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, helpfulCount: Number(e.target.value) } : prev,
                              )
                            }
                            className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </label>

                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] pt-5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={editDraft.approved}
                            onChange={(e) =>
                              setEditDraft((prev) =>
                                prev ? { ...prev, approved: e.target.checked } : prev,
                              )
                            }
                            className="h-4 w-4 accent-[#16A34A] rounded"
                          />
                          Yayında göster
                        </label>
                      </div>

                      <label className="block space-y-1">
                        <span className="flex items-center justify-between text-[11px] font-medium text-[#475569]">
                          <span>Yorum Metni</span>
                          <span className="tabular-nums text-[#64748B]">
                            {editDraft.comment.length}/1200
                          </span>
                        </span>
                        <textarea
                          rows={3}
                          maxLength={1200}
                          value={editDraft.comment}
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev ? { ...prev, comment: e.target.value } : prev,
                            )
                          }
                          className="w-full px-3 py-2 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] leading-relaxed focus:outline-none focus:border-[#EA580C]"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="flex items-center justify-between text-[11px] font-medium text-[#475569]">
                          <span>Mağaza Yanıtı (İsteğe Bağlı)</span>
                          <span className="tabular-nums text-[#64748B]">
                            {editDraft.adminReply.length}/800
                          </span>
                        </span>
                        <input
                          type="text"
                          maxLength={800}
                          value={editDraft.adminReply}
                          placeholder="Müşteriye gösterilecek mağaza yanıtını yazın…"
                          onChange={(e) =>
                            setEditDraft((prev) =>
                              prev ? { ...prev, adminReply: e.target.value } : prev,
                            )
                          }
                          className="w-full h-9 px-3 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                        />
                      </label>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={cancelEdit}
                          className="btn-secondary h-9 px-3.5 text-xs"
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          disabled={savingId === r.id}
                          onClick={() => void handleSaveEdit(r)}
                          className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5"
                        >
                          {savingId === r.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Değişiklikleri Kaydet
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm text-[#0F172A] leading-relaxed">{r.comment}</p>

                      {r.adminReply && !isReplyOpen && (
                        <p className="text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5">
                          <span className="font-semibold text-[#0F172A]">Mağaza Yanıtı:</span>{' '}
                          {r.adminReply}
                        </p>
                      )}
                    </>
                  )}

                  {isReplyOpen && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        value={replyDrafts[r.id] ?? ''}
                        onChange={(e) =>
                          setReplyDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))
                        }
                        placeholder="Müşteriye gösterilecek mağaza yanıtını yazın…"
                        maxLength={800}
                        className="flex-1 h-9 px-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
                      />
                      <button
                        type="button"
                        disabled={savingId === r.id}
                        onClick={() => void handleUpdate(r, r.approved, replyDrafts[r.id])}
                        className="btn-primary h-9 px-4 text-xs whitespace-nowrap shrink-0"
                      >
                        Yanıtı Kaydet
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="px-5 pb-4">
              <AdminPaginationBar
                page={page}
                pageSize={pageSize}
                totalItems={filtered.length}
                onPageChange={setPage}
                itemLabel="yorum"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
