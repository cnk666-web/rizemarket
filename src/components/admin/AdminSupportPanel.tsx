import { useCallback, useEffect, useMemo, useState } from 'react';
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
  CheckCircle2,
  ChevronDown,
  Loader2,
  RefreshCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { SUPPORT_TICKET_STATUSES } from '../../lib/validation';
import type { SupportTicketRecord, SupportTicketStatus } from '../../types';
import { AdminPaginationBar } from './AdminPaginationBar';

interface AdminSupportPanelProps {
  user: User;
  onOpenCountChange?: (count: number) => void;
}

function getTicketStatusColor(status: SupportTicketStatus): string {
  switch (status) {
    case 'Yanıt Bekliyor':
      return 'text-[#EA580C]';
    case 'İnceleniyor':
      return 'text-amber-600';
    case 'Yanıtlandı':
      return 'text-[#16A34A]';
    default:
      return 'text-[#64748B]';
  }
}

export function AdminSupportPanel({ user, onOpenCountChange }: AdminSupportPanelProps) {
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Tümü' | SupportTicketStatus>('Tümü');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [statusDrafts, setStatusDrafts] = useState<Record<string, SupportTicketStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(
        query(collection(db, 'supportRequests'), orderBy('createdAt', 'desc'), limit(250)),
      );
      const list: SupportTicketRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId ?? ''),
          customerName: data.customerName ? String(data.customerName) : undefined,
          customerEmail: data.customerEmail ? String(data.customerEmail) : undefined,
          topic: String(data.topic ?? 'Genel'),
          subject: String(data.subject ?? ''),
          message: String(data.message ?? ''),
          status: (SUPPORT_TICKET_STATUSES.includes(data.status)
            ? data.status
            : 'Yanıt Bekliyor') as SupportTicketStatus,
          adminReply: String(data.adminReply ?? ''),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
      });
      setTickets(list);
      const rd: Record<string, string> = {};
      const sd: Record<string, SupportTicketStatus> = {};
      for (const t of list) {
        rd[t.id] = t.adminReply;
        sd[t.id] = t.status;
      }
      setReplyDrafts(rd);
      setStatusDrafts(sd);
      onOpenCountChange?.(
        list.filter((t) => t.status === 'Yanıt Bekliyor' || t.status === 'İnceleniyor').length,
      );
    } catch (err) {
      setErrorMsg('Destek talepleri yüklenirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'supportRequests');
      } catch {
        // Shown inline
      }
    } finally {
      setLoading(false);
    }
  }, [onOpenCountChange]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const filtered = useMemo(
    () => (statusFilter === 'Tümü' ? tickets : tickets.filter((t) => t.status === statusFilter)),
    [tickets, statusFilter],
  );
  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  const handleSave = async (ticket: SupportTicketRecord) => {
    setSavingId(ticket.id);
    setErrorMsg('');
    try {
      const nextReply = (replyDrafts[ticket.id] ?? '').trim().slice(0, 1200);
      let nextStatus = statusDrafts[ticket.id] ?? ticket.status;
      if (nextReply && nextStatus === 'Yanıt Bekliyor') {
        nextStatus = 'Yanıtlandı';
      }
      await updateDoc(doc(db, 'supportRequests', ticket.id), {
        status: nextStatus,
        adminReply: nextReply,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(user, {
        action: 'support_updated',
        targetType: 'support',
        targetId: ticket.id,
        summary: `Destek talebi güncellendi: ${ticket.subject} (${nextStatus})`,
      });
      setTickets((prev) => {
        const next = prev.map((t) =>
          t.id === ticket.id ? { ...t, status: nextStatus, adminReply: nextReply } : t,
        );
        onOpenCountChange?.(
          next.filter((t) => t.status === 'Yanıt Bekliyor' || t.status === 'İnceleniyor').length,
        );
        return next;
      });
      setStatusDrafts((prev) => ({ ...prev, [ticket.id]: nextStatus }));
      setFeedback('Destek yanıtı kaydedildi.');
    } catch {
      setErrorMsg('Destek talebi güncellenemedi.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (ticket: SupportTicketRecord) => {
    setErrorMsg('');
    try {
      await deleteDoc(doc(db, 'supportRequests', ticket.id));
      await logAdminAction(user, {
        action: 'support_deleted',
        targetType: 'support',
        targetId: ticket.id,
        summary: `Destek talebi silindi: ${ticket.subject}`,
      });
      setConfirmDeleteId(null);
      if (expandedId === ticket.id) setExpandedId(null);
      setTickets((prev) => {
        const next = prev.filter((t) => t.id !== ticket.id);
        onOpenCountChange?.(
          next.filter((t) => t.status === 'Yanıt Bekliyor' || t.status === 'İnceleniyor').length,
        );
        return next;
      });
      setFeedback('Talep silindi.');
    } catch {
      setErrorMsg('Talep silinemedi.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Status Filter & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] flex-wrap">
          {(['Tümü', ...SUPPORT_TICKET_STATUSES] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void loadTickets()}
          className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </button>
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

      {/* Expandable Accordion Ticket Rows */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="h-4 w-4 animate-spin" /> Talepler yükleniyor…
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-1">
            <p className="text-sm font-medium text-[#0F172A]">Bu durumda destek talebi yok</p>
            <p className="text-xs text-[#64748B]">
              Müşteriler destek formu gönderdiğinde burada listelenir.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E8F0]">
            {paginated.map((t) => {
              const isOpen = expandedId === t.id;
              return (
                <div key={t.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : t.id)}
                    aria-expanded={isOpen}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors text-left cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-semibold text-[#0F172A] truncate">
                          {t.subject}
                        </span>
                        <span className="text-xs text-[#64748B] shrink-0">· {t.topic}</span>
                      </div>
                      <p className="text-xs text-[#64748B] truncate">
                        {t.customerName || 'Müşteri'}
                        {t.customerEmail ? ` · ${t.customerEmail}` : ''}
                        {t.createdAt ? ` · ${t.createdAt.toLocaleDateString('tr-TR')}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${getTicketStatusColor(
                          t.status,
                        )}`}
                      >
                        {t.status}
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#64748B] transition-transform duration-150 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-3 border-t border-[#E2E8F0] bg-[#F8FAFC]/50 space-y-3.5">
                      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-3.5 text-sm text-[#0F172A] whitespace-pre-line leading-relaxed">
                        {t.message}
                      </div>

                      <div className="space-y-2.5">
                        <textarea
                          rows={3}
                          value={replyDrafts[t.id] ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                          }
                          placeholder="Müşteriye gösterilecek yanıtı yazın…"
                          maxLength={1200}
                          className="w-full p-3 text-sm rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <select
                              value={statusDrafts[t.id] ?? t.status}
                              onChange={(e) =>
                                setStatusDrafts((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value as SupportTicketStatus,
                                }))
                              }
                              className="h-9 px-3 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] cursor-pointer"
                            >
                              {SUPPORT_TICKET_STATUSES.map((s) => (
                                <option key={s} value={s}>
                                  {s}
                                </option>
                              ))}
                            </select>

                            {confirmDeleteId === t.id ? (
                              <span className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(t)}
                                  className="h-9 px-3 rounded-xl bg-red-600 text-white text-xs font-medium cursor-pointer"
                                >
                                  Silmeyi Onayla
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-9 px-2.5 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-xs text-[#64748B] cursor-pointer"
                                >
                                  Vazgeç
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(t.id)}
                                aria-label="Talebi sil"
                                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#64748B] hover:border-red-200 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Sil
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={savingId === t.id}
                            onClick={() => void handleSave(t)}
                            className="btn-primary h-9 px-4 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
                          >
                            {savingId === t.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            {savingId === t.id ? 'Kaydediliyor…' : 'Yanıtı Kaydet'}
                          </button>
                        </div>
                      </div>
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
                itemLabel="talep"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
