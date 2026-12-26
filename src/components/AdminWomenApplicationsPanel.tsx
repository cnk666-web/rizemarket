import { useCallback, useEffect, useMemo, useState } from 'react';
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
} from '../lib/firestoreCompat';
import {
  HandHeart,
  Loader2,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  WomenProducerApplicationRecord,
  WomenProducerApplicationStatus,
  WomenProducerCategory,
  WomenProducerScale,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { WOMEN_PRODUCER_LIMITS, WOMEN_PRODUCER_STATUSES } from '../lib/validation';
import { AdminPaginationBar } from './admin/AdminPaginationBar';

function getStatusAccent(status: WomenProducerApplicationStatus): string {
  switch (status) {
    case 'Onaylandı':
      return 'text-[#16A34A] dark:text-[#4ADE80]';
    case 'İnceleniyor':
      return 'text-[#EA580C] dark:text-[#FB923C]';
    case 'Arşivlendi':
      return 'text-[#64748B] dark:text-[#9CA3AF]';
    default:
      return 'text-[#BE123C] dark:text-[#FDA4AF]';
  }
}

function formatDateTR(date?: Date | null): string {
  if (!date) return '—';
  try {
    return date.toLocaleString('tr-TR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

interface AdminWomenApplicationsPanelProps {
  onPendingCountChange?: (count: number) => void;
}

export function AdminWomenApplicationsPanel({
  onPendingCountChange,
}: AdminWomenApplicationsPanelProps) {
  const [applications, setApplications] = useState<WomenProducerApplicationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'Tümü' | WomenProducerApplicationStatus>('Tümü');
  const [searchText, setSearchText] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const loadApplications = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const q = query(
        collection(db, 'womenProducerApplications'),
        orderBy('createdAt', 'desc'),
        limit(500),
      );
      const snap = await getDocs(q);
      const loaded: WomenProducerApplicationRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          applicantName: String(data.applicantName || ''),
          workshopName: String(data.workshopName || ''),
          phone: String(data.phone || ''),
          email: String(data.email || ''),
          district: String(data.district || ''),
          productCategory: (data.productCategory as WomenProducerCategory) || 'Diğer',
          productionScale:
            (data.productionScale as WomenProducerScale) || 'Küçük Ölçekli Ev Üretimi',
          productSummary: String(data.productSummary || ''),
          status: (data.status as WomenProducerApplicationStatus) || 'Yeni Başvuru',
          adminNote: String(data.adminNote || ''),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
      });
      setApplications(loaded);
      const drafts: Record<string, string> = {};
      for (const app of loaded) {
        drafts[app.id] = app.adminNote || '';
      }
      setNoteDrafts(drafts);
      onPendingCountChange?.(loaded.filter((a) => a.status === 'Yeni Başvuru').length);
    } catch (err) {
      setErrorMsg('Başvurular yüklenirken bir hata oluştu. Lütfen tekrar deneyin.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'womenProducerApplications');
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const countsByStatus = useMemo(() => {
    const counts: Record<'Tümü' | WomenProducerApplicationStatus, number> = {
      Tümü: applications.length,
      'Yeni Başvuru': 0,
      İnceleniyor: 0,
      Onaylandı: 0,
      Arşivlendi: 0,
    };
    for (const app of applications) {
      counts[app.status] = (counts[app.status] ?? 0) + 1;
    }
    return counts;
  }, [applications]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLocaleLowerCase('tr-TR');
    return applications.filter((app) => {
      if (statusFilter !== 'Tümü' && app.status !== statusFilter) return false;
      if (!q) return true;
      const hay =
        `${app.applicantName} ${app.workshopName} ${app.district} ${app.productCategory} ${app.phone} ${app.productSummary} ${app.adminNote || ''}`.toLocaleLowerCase(
          'tr-TR',
        );
      return hay.includes(q);
    });
  }, [applications, statusFilter, searchText]);

  const paginated = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page],
  );

  async function handleStatusChange(
    applicationId: string,
    nextStatus: WomenProducerApplicationStatus,
  ) {
    setUpdatingId(applicationId);
    setFeedback('');
    setErrorMsg('');
    try {
      const currentNote = (noteDrafts[applicationId] ?? '').trim().slice(0, WOMEN_PRODUCER_LIMITS.adminNoteMax);
      await updateDoc(doc(db, 'womenProducerApplications', applicationId), {
        status: nextStatus,
        adminNote: currentNote,
        updatedAt: serverTimestamp(),
      });
      setApplications((prev) => {
        const next = prev.map((item) =>
          item.id === applicationId
            ? { ...item, status: nextStatus, adminNote: currentNote, updatedAt: new Date() }
            : item,
        );
        onPendingCountChange?.(next.filter((a) => a.status === 'Yeni Başvuru').length);
        return next;
      });
      setFeedback(`Başvuru durumu "${nextStatus}" olarak güncellendi.`);
    } catch (err) {
      setErrorMsg('Başvuru durumu güncellenemedi.');
      try {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `womenProducerApplications/${applicationId}`,
        );
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleSaveNote(item: WomenProducerApplicationRecord) {
    setUpdatingId(item.id);
    setFeedback('');
    setErrorMsg('');
    try {
      const note = (noteDrafts[item.id] ?? '').trim().slice(0, WOMEN_PRODUCER_LIMITS.adminNoteMax);
      await updateDoc(doc(db, 'womenProducerApplications', item.id), {
        status: item.status,
        adminNote: note,
        updatedAt: serverTimestamp(),
      });
      setApplications((prev) =>
        prev.map((a) => (a.id === item.id ? { ...a, adminNote: note, updatedAt: new Date() } : a)),
      );
      setFeedback('Değerlendirme notu kaydedildi.');
    } catch (err) {
      setErrorMsg('Not kaydedilemedi.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `womenProducerApplications/${item.id}`);
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleDelete(applicationId: string) {
    setDeletingId(applicationId);
    setFeedback('');
    setErrorMsg('');
    try {
      await deleteDoc(doc(db, 'womenProducerApplications', applicationId));
      setApplications((prev) => {
        const next = prev.filter((item) => item.id !== applicationId);
        onPendingCountChange?.(next.filter((a) => a.status === 'Yeni Başvuru').length);
        return next;
      });
      setConfirmDeleteId(null);
      setFeedback('Üretici başvurusu kalıcı olarak silindi.');
    } catch (err) {
      setErrorMsg('Başvuru silinemedi.');
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `womenProducerApplications/${applicationId}`,
        );
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['Tümü', ...WOMEN_PRODUCER_STATUSES] as const).map((status) => {
            const active = statusFilter === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() => {
                  setStatusFilter(status);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#BE123C] text-white font-semibold'
                    : 'bg-[#F8FAFC] dark:bg-[#1E1E1E] text-[#475569] dark:text-[#D4D4D4] border border-[#E2E8F0] dark:border-[#303030] hover:border-[#FDA4AF] hover:text-[#BE123C]'
                }`}
              >
                <span>{status}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-85">
                  {countsByStatus[status]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                setPage(1);
              }}
              placeholder="İsim, ilçe, ürün ara..."
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#333333] bg-[#FFFFFF] dark:bg-[#141414] text-xs text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadApplications()}
            className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Yenile</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-[#E2E8F0] dark:border-[#303030] bg-[#F8FAFC] dark:bg-[#1C1C1C] px-4 py-2.5 text-xs font-medium text-[#0F172A] dark:text-white">
          {feedback}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-[#2E2E2E] p-12 flex flex-col items-center justify-center gap-2 text-xs text-[#64748B]">
          <Loader2 className="w-5 h-5 animate-spin text-[#BE123C]" />
          <span>Üretici başvuruları yükleniyor...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-[#2E2E2E] p-12 text-center space-y-2">
          <HandHeart className="w-7 h-7 mx-auto text-[#BE123C] opacity-70" />
          <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
            {applications.length === 0
              ? 'Henüz kadın girişimci üretici başvurusu bulunmuyor'
              : 'Seçili filtreye uygun başvuru bulunamadı'}
          </p>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Kadın Emeği sayfasındaki başvuru formundan gönderilen tüm üretici talepleri burada
            listelenir.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {paginated.map((item) => {
            const isUpdating = updatingId === item.id;
            const isDeleting = deletingId === item.id;
            const awaitingDelete = confirmDeleteId === item.id;

            return (
              <article
                key={item.id}
                className="rounded-xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#181818] p-5 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                        {item.applicantName}
                      </h3>
                      {item.workshopName && (
                        <>
                          <span aria-hidden="true" className="text-[#CBD5E1]">
                            ·
                          </span>
                          <span className="text-xs font-medium text-[#475569] dark:text-[#CBD5E1]">
                            {item.workshopName}
                          </span>
                        </>
                      )}
                    </div>

                    <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                      {item.productCategory} · {item.productionScale} ·{' '}
                      <span className={`font-semibold ${getStatusAccent(item.status)}`}>
                        {item.status}
                      </span>{' '}
                      · <span className="tabular-nums">{formatDateTR(item.createdAt)}</span>
                    </p>
                  </div>

                  {/* Status selector & delete controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <select
                      aria-label={`${item.applicantName} başvuru durumu`}
                      disabled={isUpdating}
                      value={item.status}
                      onChange={(e) =>
                        void handleStatusChange(
                          item.id,
                          e.target.value as WomenProducerApplicationStatus,
                        )
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#3A3A3A] bg-[#F8FAFC] dark:bg-[#141414] text-xs font-medium text-[#0F172A] dark:text-white focus:outline-none focus:border-[#BE123C] cursor-pointer disabled:opacity-50"
                    >
                      {WOMEN_PRODUCER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    {awaitingDelete ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleDelete(item.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#991B1B] text-white text-xs font-semibold hover:bg-[#7F1D1D] cursor-pointer disabled:opacity-50"
                        >
                          {isDeleting ? 'Siliniyor...' : 'Silmeyi Onayla'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#363636] text-xs text-[#475569] dark:text-[#D4D4D4] cursor-pointer"
                        >
                          Vazgeç
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(item.id)}
                        aria-label="Başvuruyu sil"
                        className="w-8 h-8 rounded-lg border border-[#E2E8F0] dark:border-[#333333] text-[#64748B] hover:text-[#991B1B] hover:border-[#FCA5A5] inline-flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-[13px] text-[#334155] dark:text-[#E5E5E5] leading-relaxed bg-[#F8FAFC] dark:bg-[#141414] rounded-lg px-4 py-3 border border-[#F1F5F9] dark:border-[#262626]">
                  {item.productSummary}
                </p>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#475569] dark:text-[#A3A3A3]">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#94A3B8]" />
                    <span>{item.district}</span>
                  </span>
                  <a
                    href={`tel:${item.phone.replace(/\s+/g, '')}`}
                    className="inline-flex items-center gap-1.5 font-medium text-[#0F172A] dark:text-white hover:text-[#BE123C] dark:hover:text-[#FDA4AF] transition-colors"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#BE123C] dark:text-[#FDA4AF]" />
                    <span className="tabular-nums">{item.phone}</span>
                  </a>
                  {item.email && (
                    <a
                      href={`mailto:${item.email}`}
                      className="inline-flex items-center gap-1.5 hover:text-[#BE123C] dark:hover:text-[#FDA4AF] transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 text-[#94A3B8]" />
                      <span>{item.email}</span>
                    </a>
                  )}
                </div>

                <div className="pt-2 border-t border-[#F1F5F9] dark:border-[#262626] flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={noteDrafts[item.id] ?? ''}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                    }
                    maxLength={WOMEN_PRODUCER_LIMITS.adminNoteMax}
                    placeholder="İç değerlendirme notu (sadece yöneticiler görür)..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#333333] bg-[#FFFFFF] dark:bg-[#141414] text-xs text-[#0F172A] dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={isUpdating}
                    onClick={() => void handleSaveNote(item)}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] dark:border-[#3A3A3A] bg-[#F8FAFC] dark:bg-[#1C1C1C] text-xs font-medium text-[#0F172A] dark:text-white hover:border-[#BE123C] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Notu Kaydet
                  </button>
                </div>
              </article>
            );
          })}
          <AdminPaginationBar
            page={page}
            pageSize={pageSize}
            totalItems={filtered.length}
            onPageChange={setPage}
            itemLabel="başvuru"
          />
        </div>
      )}
    </div>
  );
}
