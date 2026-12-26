import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from '../../lib/firestoreCompat';
import { Loader2, RefreshCw, Search } from 'lucide-react';
import type { StockMovementReason, StockMovementRecord } from '../../types';
import { db } from '../../lib/firebase';

export function AdminStockLedgerTab() {
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const loadMovements = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(
        query(collection(db, 'stockMovements'), orderBy('createdAt', 'desc'), limit(150)),
      );
      const list: StockMovementRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          productId: String(data.productId || ''),
          sku: String(data.sku || ''),
          productTitle: String(data.productTitle || ''),
          delta: Number(data.delta) || 0,
          previousStock: Number(data.previousStock) || 0,
          nextStock: Number(data.nextStock) || 0,
          reason: (data.reason as StockMovementReason) || 'Manuel Güncelleme',
          referenceCode: data.referenceCode ? String(data.referenceCode) : undefined,
          actorUid: String(data.actorUid || ''),
          actorEmail: String(data.actorEmail || ''),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
        };
      });
      setMovements(list);
    } catch {
      setErrorMsg('Stok hareket geçmişi yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMovements();
  }, [loadMovements]);

  const filtered = movements.filter((m) => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    if (!q) return true;
    return `${m.productTitle} ${m.sku} ${m.reason} ${m.referenceCode || ''} ${m.actorEmail}`
      .toLocaleLowerCase('tr-TR')
      .includes(q);
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ürün, SKU, sipariş no veya işlem nedeni ara..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
          />
        </div>
        <button
          type="button"
          onClick={() => void loadMovements()}
          className="btn-secondary h-9 px-3 text-xs inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </button>
      </div>

      {errorMsg && <p className="text-xs text-[#8C2F2F]">{errorMsg}</p>}

      <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto bg-[#FFFFFF]">
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="w-4 h-4 animate-spin" />
            Stok hareketleri yükleniyor...
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#64748B]">
            Henüz kayıtlı stok hareketi bulunmuyor. Stok güncellediğinizde veya sipariş/iade
            işlediğinizde tüm değişiklikler otomatik olarak burada kaydedilir.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs min-w-[680px]">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                <th className="py-2.5 px-4 font-medium">Tarih</th>
                <th className="py-2.5 px-3 font-medium">Ürün / SKU</th>
                <th className="py-2.5 px-3 font-medium">Neden</th>
                <th className="py-2.5 px-3 font-medium text-right">Değişim</th>
                <th className="py-2.5 px-3 font-medium text-right">Önceki → Yeni</th>
                <th className="py-2.5 px-4 font-medium text-right">Yönetici</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-[#F8FAFC]/80">
                  <td className="py-2.5 px-4 font-mono tabular-nums text-[#64748B] whitespace-nowrap">
                    {m.createdAt
                      ? m.createdAt.toLocaleString('tr-TR', {
                          day: '2-digit',
                          month: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-medium text-[#0F172A] truncate max-w-[220px]">
                      {m.productTitle}
                    </p>
                    <p className="font-mono text-[11px] text-[#64748B]">{m.sku}</p>
                  </td>
                  <td className="py-2.5 px-3 text-[#475569]">
                    {m.reason}
                    {m.referenceCode ? (
                      <span className="font-mono text-[11px] text-[#EA580C] ml-1.5">
                        {m.referenceCode}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                    <span className={m.delta >= 0 ? 'text-[#16A34A]' : 'text-[#8C2F2F]'}>
                      {m.delta > 0 ? `+${m.delta}` : m.delta}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#475569] whitespace-nowrap">
                    {m.previousStock} → <strong className="text-[#0F172A]">{m.nextStock}</strong>
                  </td>
                  <td className="py-2.5 px-4 text-right text-[11px] text-[#64748B] truncate max-w-[160px]">
                    {m.actorEmail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
