import { useMemo } from 'react';
import { Printer, X } from 'lucide-react';
import type { OrderItemRecord, OrderRecord } from '../../types';
import { formatTRY } from '../../lib/firebase';

interface AdminBulkPickingModalProps {
  orders: OrderRecord[];
  itemsByOrder: Record<string, OrderItemRecord[]>;
  onClose: () => void;
}

export function AdminBulkPickingModal({
  orders,
  itemsByOrder,
  onClose,
}: AdminBulkPickingModalProps) {
  const aggregatedItems = useMemo(() => {
    const map = new Map<string, { title: string; variant: string; qty: number }>();
    for (const order of orders) {
      const list = itemsByOrder[order.id] || [];
      for (const item of list) {
        const key = `${item.productId}::${item.variant || 'Standart'}`;
        const prev = map.get(key) ?? {
          title: item.title,
          variant: item.variant || 'Standart',
          qty: 0,
        };
        map.set(key, { ...prev, qty: prev.qty + item.quantity });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
  }, [orders, itemsByOrder]);

  const totalUnits = aggregatedItems.reduce((sum, item) => sum + item.qty, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-[2px] p-4 print:bg-white print:p-0 print:static"
      role="dialog"
      aria-modal="true"
      aria-label="Toplu Hazırlık ve Paketleme Listesi"
    >
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-xl max-w-3xl w-full max-h-[90vh] overflow-y-auto print:border-0 print:shadow-none print:rounded-none print:max-w-none print:max-h-none">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] print:hidden">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Toplu Hazırlık &amp; Paketleme Listesi ({orders.length} sipariş)
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Depodan toplanacak toplam ürün özeti ve sipariş bazlı kontrol listesi
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-primary h-9 px-4 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Yazdır
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 text-[#0F172A]">
          <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-4">
            <div>
              <p className="font-display text-lg font-semibold text-[#0F172A]">
                Rizeden.net · Depo Toplama Listesi
              </p>
              <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                {orders.length} sipariş · Toplam {totalUnits} parça ürün
              </p>
            </div>
            <p className="text-xs font-mono text-[#64748B] tabular-nums">
              {new Date().toLocaleString('tr-TR')}
            </p>
          </div>

          {/* Aggregated Pick Summary */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-[#0F172A]">
              1. Depodan Toplanacak Ürünler (Özet)
            </h4>
            <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left text-[#64748B]">
                    <th className="py-2 px-3 w-10 font-medium">Ok</th>
                    <th className="py-2 px-3 font-medium">Ürün Adı</th>
                    <th className="py-2 px-3 font-medium">Varyant</th>
                    <th className="py-2 px-3 font-medium text-right">Toplam Adet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {aggregatedItems.map((item, idx) => (
                    <tr key={`${item.title}-${item.variant}-${idx}`}>
                      <td className="py-2 px-3 font-mono text-[#64748B]">[ ]</td>
                      <td className="py-2 px-3 font-medium text-[#0F172A]">{item.title}</td>
                      <td className="py-2 px-3 text-[#64748B]">{item.variant}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                        {item.qty}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Individual Orders Breakdown */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-semibold text-[#0F172A]">
              2. Sipariş Bazlı Paketleme Listesi
            </h4>
            <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl">
              {orders.map((order) => {
                const items = itemsByOrder[order.id] || [];
                return (
                  <div key={order.id} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="font-medium text-[#0F172A]">
                        <span className="font-mono font-semibold">{order.orderNumber}</span> ·{' '}
                        {order.customerName} ({order.shippingCity})
                      </div>
                      <div className="font-mono tabular-nums text-[#475569]">
                        {order.paymentMethod} · {formatTRY(order.total)}
                      </div>
                    </div>
                    <p className="text-[11px] text-[#64748B]">
                      {order.shippingAddress} · {order.postalCode} {order.shippingCity} ·{' '}
                      {order.customerPhone}
                    </p>
                    <ul className="text-xs text-[#334155] space-y-1 pt-1">
                      {items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2">
                          <span>
                            [ ] <strong>{item.quantity}×</strong> {item.title}{' '}
                            <span className="text-[#64748B]">({item.variant || 'Standart'})</span>
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[#64748B]">
                            {formatTRY(item.unitPrice * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {order.customerNote && (
                      <p className="text-[11px] text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded px-2.5 py-1">
                        Müşteri Notu: {order.customerNote}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
