import { useMemo, useState } from 'react';
import { CreditCard, MapPin, PackageCheck } from 'lucide-react';
import type { OrderItemRecord, OrderRecord } from '../../types';
import { formatTRY as formatPrice } from '../../lib/firebase';

type DateRangeKey = 'all' | 'today' | '7d' | '30d';

const RANGE_OPTIONS: { key: DateRangeKey; label: string }[] = [
  { key: 'today', label: 'Bugün' },
  { key: '7d', label: '7 Gün' },
  { key: '30d', label: '30 Gün' },
  { key: 'all', label: 'Tümü' },
];

interface AdminAnalyticsSectionProps {
  orders: OrderRecord[];
  orderItemsMap: Record<string, OrderItemRecord[]>;
}

export function AdminAnalyticsSection({ orders, orderItemsMap }: AdminAnalyticsSectionProps) {
  const [range, setRange] = useState<DateRangeKey>('30d');

  const filteredOrders = useMemo(() => {
    if (range === 'all') return orders;
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff =
      range === 'today'
        ? startOfToday.getTime()
        : range === '7d'
          ? now - 7 * 86400_000
          : now - 30 * 86400_000;
    return orders.filter((o) => {
      const ts = o.createdAt ? o.createdAt.getTime() : 0;
      return ts >= cutoff;
    });
  }, [orders, range]);

  const metrics = useMemo(() => {
    const valid = filteredOrders.filter((o) => o.status !== 'İptal Edildi');
    const cancelled = filteredOrders.filter((o) => o.status === 'İptal Edildi');
    const revenue = valid.reduce((sum, o) => sum + o.total, 0);
    const avgOrder = valid.length > 0 ? revenue / valid.length : 0;
    const cancelRate =
      filteredOrders.length > 0 ? (cancelled.length / filteredOrders.length) * 100 : 0;

    const dayMap = new Map<string, number>();
    for (const o of valid) {
      if (!o.createdAt) continue;
      const key = o.createdAt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
      dayMap.set(key, (dayMap.get(key) ?? 0) + o.total);
    }
    const trend = Array.from(dayMap.entries()).slice(-10).map(([label, value]) => ({ label, value }));
    const maxTrend = Math.max(1, ...trend.map((t) => t.value));

    const cityMap = new Map<string, { count: number; total: number }>();
    for (const o of valid) {
      const city = (o.shippingCity || 'Diğer').trim();
      const prev = cityMap.get(city) ?? { count: 0, total: 0 };
      cityMap.set(city, { count: prev.count + 1, total: prev.total + o.total });
    }
    const topCities = Array.from(cityMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 5);

    const paymentMap = new Map<string, number>();
    for (const o of valid) {
      paymentMap.set(o.paymentMethod, (paymentMap.get(o.paymentMethod) ?? 0) + 1);
    }
    const paymentBreakdown = Array.from(paymentMap.entries()).map(([method, count]) => ({
      method,
      count,
      pct: valid.length > 0 ? Math.round((count / valid.length) * 100) : 0,
    }));

    const prodMap = new Map<string, { title: string; qty: number; revenue: number }>();
    for (const o of valid) {
      const items = orderItemsMap[o.id];
      if (!items) continue;
      for (const item of items) {
        const prev = prodMap.get(item.productId) ?? { title: item.title, qty: 0, revenue: 0 };
        prodMap.set(item.productId, {
          title: item.title,
          qty: prev.qty + item.quantity,
          revenue: prev.revenue + item.unitPrice * item.quantity,
        });
      }
    }
    const topProducts = Array.from(prodMap.values())
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return {
      totalCount: filteredOrders.length,
      validCount: valid.length,
      cancelledCount: cancelled.length,
      revenue,
      avgOrder,
      cancelRate,
      trend,
      maxTrend,
      topCities,
      paymentBreakdown,
      topProducts,
    };
  }, [filteredOrders, orderItemsMap]);

  return (
    <div className="space-y-4">
      {/* Range Segmented Control */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs font-medium text-[#64748B]">
          Dönem özeti · <span className="tabular-nums text-[#0F172A]">{metrics.totalCount}</span>{' '}
          sipariş incelendi
        </p>
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setRange(opt.key)}
              className={`h-7 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                range === opt.key
                  ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Clean Single-Row Metric Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden divide-y lg:divide-y-0 sm:divide-x divide-[#E2E8F0]">
        <div className="p-4">
          <p className="text-xs text-[#64748B]">Dönem Cirosu</p>
          <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums mt-1">
            {formatPrice(metrics.revenue)}
          </p>
          <p className="text-[11px] text-[#64748B] tabular-nums mt-0.5">
            {metrics.validCount} aktif sipariş
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#64748B]">Ortalama Sepet</p>
          <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums mt-1">
            {formatPrice(metrics.avgOrder)}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">İptaller hariç</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#64748B]">Toplam Sipariş</p>
          <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums mt-1">
            {metrics.totalCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Seçili aralıkta</p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#64748B]">İptal Oranı</p>
          <p className="font-mono text-lg font-semibold text-[#0F172A] tabular-nums mt-1">
            %{metrics.cancelRate.toFixed(1)}
          </p>
          <p className="text-[11px] text-[#64748B] tabular-nums mt-0.5">
            {metrics.cancelledCount} iptal
          </p>
        </div>
      </div>

      {/* Chart + Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#0F172A] mb-3">Günlük Ciro Dağılımı</p>
          {metrics.trend.length === 0 ? (
            <p className="text-xs text-[#64748B] py-12 text-center">
              Seçili dönemde sipariş verisi bulunamadı.
            </p>
          ) : (
            <div className="h-44 flex items-end gap-2.5 pt-4">
              {metrics.trend.map((pt) => {
                const heightPct = Math.max(10, Math.round((pt.value / metrics.maxTrend) * 100));
                return (
                  <div
                    key={pt.label}
                    className="flex-1 min-w-0 flex flex-col items-center justify-end h-full gap-1.5"
                    title={`${pt.label}: ${formatPrice(pt.value)}`}
                  >
                    <span className="text-[10px] font-mono text-[#64748B] tabular-nums truncate max-w-full">
                      ₺{Math.round(pt.value)}
                    </span>
                    <div
                      className="w-full max-w-[36px] rounded-t-md bg-[#EA580C]/85 hover:bg-[#EA580C] transition-colors"
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="text-[10px] font-mono text-[#64748B] tabular-nums truncate max-w-full">
                      {pt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4 space-y-4">
          <div>
            <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mb-2.5">
              <MapPin className="h-3.5 w-3.5 text-[#64748B]" /> Öne Çıkan Şehirler
            </p>
            {metrics.topCities.length === 0 ? (
              <p className="text-xs text-[#64748B]">Veri yok.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {metrics.topCities.map(([city, info]) => (
                  <li key={city} className="flex items-center justify-between gap-2">
                    <span className="text-[#0F172A] font-medium truncate">{city}</span>
                    <span className="text-[#64748B] font-mono tabular-nums shrink-0">
                      {info.count} · {formatPrice(info.total)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="border-t border-[#E2E8F0] pt-3.5">
            <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mb-2.5">
              <CreditCard className="h-3.5 w-3.5 text-[#64748B]" /> Ödeme Yöntemleri
            </p>
            {metrics.paymentBreakdown.length === 0 ? (
              <p className="text-xs text-[#64748B]">Veri yok.</p>
            ) : (
              <div className="space-y-2.5">
                {metrics.paymentBreakdown.map((item) => (
                  <div key={item.method} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-[#334155] font-medium">{item.method}</span>
                      <span className="text-[#64748B] font-mono tabular-nums">
                        {item.count} (%{item.pct})
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-[#F1F5F9] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#EA580C] rounded-full"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {metrics.topProducts.length > 0 && (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-4">
          <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mb-3">
            <PackageCheck className="h-3.5 w-3.5 text-[#64748B]" /> En Çok Satan Ürünler
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {metrics.topProducts.map((p) => (
              <div
                key={p.title}
                className="border border-[#E2E8F0] rounded-lg px-3 py-2.5 bg-[#F8FAFC]"
              >
                <p className="text-xs font-medium text-[#0F172A] truncate">{p.title}</p>
                <p className="text-[11px] text-[#64748B] font-mono tabular-nums mt-0.5">
                  {p.qty} adet · {formatPrice(p.revenue)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
