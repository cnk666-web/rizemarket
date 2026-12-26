import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  clearErrorLogs,
  getErrorLogs,
  removeErrorLog,
  subscribeErrorLogs,
  type ErrorLogEntry,
  type ErrorLogSource,
} from '../../lib/errorLogs';

const SOURCE_LABELS: Record<ErrorLogSource, string> = {
  database: 'Veritabanı',
  firestore: 'Eski Kayıt',
  upload: 'Görsel Yükleme',
  api: 'API / Sunucu',
  validation: 'Doğrulama',
  runtime: 'Uygulama',
};

const SOURCE_STYLES: Record<ErrorLogSource, string> = {
  database: 'bg-red-50 text-[#8C2F2F] border-red-200',
  firestore: 'bg-red-50 text-[#8C2F2F] border-red-200',
  upload: 'bg-amber-50 text-[#9A3412] border-amber-200',
  api: 'bg-orange-50 text-[#C2410C] border-orange-200',
  validation: 'bg-slate-100 text-[#334155] border-slate-200',
  runtime: 'bg-purple-50 text-purple-800 border-purple-200',
};

export function AdminErrorLogsPanel() {
  const [logs, setLogs] = useState<ErrorLogEntry[]>(() => getErrorLogs());
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | ErrorLogSource>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    return subscribeErrorLogs((entries) => {
      setLogs(entries);
    });
  }, []);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return logs.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      const haystack = [
        item.code,
        item.message,
        item.source,
        item.path || '',
        item.operation || '',
        item.details ? JSON.stringify(item.details) : '',
      ]
        .join(' ')
        .toLocaleLowerCase('tr-TR');
      return haystack.includes(q);
    });
  }, [logs, searchQuery, sourceFilter]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Clipboard API unavailable
    }
  }

  const countBySource = useMemo(() => {
    const counts: Record<string, number> = { all: logs.length };
    for (const item of logs) {
      counts[item.source] = (counts[item.source] || 0) + 1;
    }
    return counts;
  }, [logs]);

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Hata kodu, ürün ID, SKU veya mesaj ara…"
              className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
            />
          </div>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value as 'all' | ErrorLogSource)}
            className="h-9 px-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
          >
            <option value="all">Tüm Kaynaklar ({countBySource.all || 0})</option>
            {(Object.keys(SOURCE_LABELS) as ErrorLogSource[]).map((key) => (
              <option key={key} value={key}>
                {SOURCE_LABELS[key]} ({countBySource[key] || 0})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLogs(getErrorLogs())}
            className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Yenile
          </button>

          {filtered.length > 0 && (
            <button
              type="button"
              onClick={() => void copyText('all', JSON.stringify(filtered, null, 2))}
              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] cursor-pointer"
            >
              {copiedId === 'all' ? (
                <Check className="w-3.5 h-3.5 text-[#16A34A]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedId === 'all' ? 'Kopyalandı' : 'Tümünü Kopyala'}
            </button>
          )}

          {logs.length > 0 &&
            (confirmClear ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    clearErrorLogs();
                    setExpandedId(null);
                    setConfirmClear(false);
                  }}
                  className="h-9 px-3 rounded-xl bg-[#8C2F2F] text-white text-xs font-medium hover:opacity-90 cursor-pointer"
                >
                  Evet, Temizle
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="h-9 px-2.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#475569] cursor-pointer"
                >
                  Vazgeç
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#8C2F2F] hover:bg-red-50 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Temizle
              </button>
            ))}
        </div>
      </div>

      {/* Info Banner */}
      <p className="text-[11px] text-[#64748B]">
        Bu bölümde veritabanı yetki/doğrulama hataları, görsel yükleme sorunları, API ve uygulama içi
        hatalar son 200 kayıt olarak bu tarayıcıda saklanır. Veritabanı yazma hatası olsa bile
        kayıtlar kaybolmaz.
      </p>

      {/* Error List */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] py-14 px-6 text-center">
          <p className="text-sm font-medium text-[#0F172A]">
            {logs.length === 0
              ? 'Henüz kaydedilmiş bir hata yok.'
              : 'Arama kriterine uygun hata kaydı bulunamadı.'}
          </p>
          <p className="text-xs text-[#64748B] mt-1">
            {logs.length === 0
              ? 'Yeni bir hata oluştuğunda kodu ve detaylarıyla burada otomatik listelenir.'
              : 'Filtreyi veya arama metnini temizleyerek tüm kayıtları görebilirsiniz.'}
          </p>
        </div>
      ) : (
        <div className="rounded-xl border border-[#E2E8F0] divide-y divide-[#E2E8F0] overflow-hidden bg-[#FFFFFF]">
          {filtered.map((entry) => {
            const isOpen = expandedId === entry.id;
            const date = new Date(entry.timestamp);
            const dateLabel = Number.isNaN(date.getTime())
              ? entry.timestamp
              : date.toLocaleString('tr-TR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                });
            const formattedJson = JSON.stringify(entry, null, 2);

            return (
              <div key={entry.id} className="text-xs">
                <div className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-[#F8FAFC]/70 transition-colors">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : entry.id)}
                    className="flex-1 min-w-0 text-left space-y-1.5 cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-semibold ${
                          SOURCE_STYLES[entry.source] || SOURCE_STYLES.runtime
                        }`}
                      >
                        {SOURCE_LABELS[entry.source] || entry.source}
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-[#8C2F2F]">
                        {entry.code}
                      </span>
                      {entry.operation && (
                        <span className="font-mono text-[10px] uppercase text-[#64748B]">
                          {entry.operation}
                        </span>
                      )}
                      {entry.path && (
                        <span className="font-mono text-[11px] text-[#475569] truncate max-w-[280px]">
                          {entry.path}
                        </span>
                      )}
                    </div>
                    <p className="text-[#0F172A] leading-relaxed break-words">{entry.message}</p>
                    <p className="font-mono tabular-nums text-[10px] text-[#64748B]">
                      {dateLabel}
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyText(entry.id, formattedJson)}
                      title="Hata detayını kopyala"
                      className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[11px] text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
                    >
                      {copiedId === entry.id ? (
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === entry.id ? 'Kopyalandı' : 'Kopyala'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : entry.id)}
                      aria-label={isOpen ? 'Detayları gizle' : 'Detayları göster'}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] cursor-pointer"
                    >
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        removeErrorLog(entry.id);
                        if (expandedId === entry.id) setExpandedId(null);
                      }}
                      title="Bu kaydı sil"
                      aria-label="Hata kaydını sil"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#8C2F2F] hover:border-red-200 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="px-4 pb-4 pt-1 bg-[#F8FAFC] border-t border-[#E2E8F0]">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] mb-2">
                      Teknik Detay (JSON)
                    </p>
                    <pre className="p-3 rounded-lg bg-[#0F172A] text-[#E2E8F0] font-mono text-[11px] overflow-x-auto leading-relaxed whitespace-pre-wrap break-all">
                      {formattedJson}
                    </pre>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
