import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from '../../lib/firestoreCompat';
import { AlertCircle, Loader2, RefreshCw, Search } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import type { AdminAuditLogRecord } from '../../types';
import { AdminPaginationBar } from './AdminPaginationBar';

const MODULE_LABELS: Record<string, string> = {
  product: 'Ürün',
  order: 'Sipariş',
  category: 'Kategori',
  coupon: 'Kupon',
  review: 'Yorum',
  support: 'Destek',
  settings: 'Vitrin & Ayar',
  admin: 'Yönetici',
  catalog: 'Katalog',
  seo: 'SEO',
};

function formatModuleLabel(raw: string): string {
  return MODULE_LABELS[raw.toLowerCase()] || raw || 'Genel';
}

export function AdminAuditLogPanel() {
  const [logs, setLogs] = useState<AdminAuditLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [targetFilter, setTargetFilter] = useState('Tümü');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(
        query(collection(db, 'adminAuditLogs'), orderBy('createdAt', 'desc'), limit(250)),
      );
      setLogs(
        snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            actorUid: String(data.actorUid ?? ''),
            actorEmail: String(data.actorEmail ?? ''),
            action: String(data.action ?? ''),
            targetType: String(data.targetType ?? ''),
            targetId: String(data.targetId ?? ''),
            summary: String(data.summary ?? ''),
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          };
        }),
      );
    } catch (err) {
      setErrorMsg('İşlem geçmişi yüklenirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'adminAuditLogs');
      } catch {
        // Inline error shown
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const targetTypes = useMemo(
    () => ['Tümü', ...Array.from(new Set(logs.map((l) => l.targetType).filter(Boolean)))],
    [logs],
  );

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return logs.filter((l) => {
      if (targetFilter !== 'Tümü' && l.targetType !== targetFilter) return false;
      if (!q) return true;
      return `${l.summary} ${l.actorEmail} ${l.action} ${l.targetId}`
        .toLocaleLowerCase('tr-TR')
        .includes(q);
    });
  }, [logs, searchQuery, targetFilter]);

  const paginated = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-5">
      {/* Compact Search & Module Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="İşlem, yönetici veya özet ara…"
              className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
            />
          </div>

          <select
            value={targetFilter}
            onChange={(e) => {
              setTargetFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 px-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
          >
            {targetTypes.map((t) => (
              <option key={t} value={t}>
                {t === 'Tümü' ? 'Tüm Modüller' : formatModuleLabel(t)}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap self-end sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Clean Log Table */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 space-y-4">
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="h-4 w-4 animate-spin" /> Kayıtlar yükleniyor…
          </div>
        ) : filtered.length === 0 ? (
          <p className="text-xs text-[#64748B] text-center py-8">
            Henüz işlem kaydı bulunmuyor.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[660px]">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-left text-[#64748B]">
                    <th className="py-2.5 pr-3 font-medium">Tarih</th>
                    <th className="py-2.5 px-3 font-medium">Modül</th>
                    <th className="py-2.5 px-3 font-medium">İşlem Özeti</th>
                    <th className="py-2.5 pl-3 font-medium text-right">Yönetici</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginated.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="py-2.5 pr-3 font-mono text-[#64748B] tabular-nums whitespace-nowrap">
                        {l.createdAt ? l.createdAt.toLocaleString('tr-TR') : '—'}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#EA580C] whitespace-nowrap">
                        {formatModuleLabel(l.targetType)}
                      </td>
                      <td className="py-2.5 px-3 text-[#0F172A]">{l.summary}</td>
                      <td className="py-2.5 pl-3 text-right text-[#64748B] whitespace-nowrap">
                        {l.actorEmail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AdminPaginationBar
              page={page}
              pageSize={pageSize}
              totalItems={filtered.length}
              onPageChange={setPage}
              itemLabel="kayıt"
            />
          </>
        )}
      </div>
    </div>
  );
}
