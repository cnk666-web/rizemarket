import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CreditCard,
  Globe,
  HandHeart,
  Headphones,
  Loader2,
  MapPin,
  MessageSquareText,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Store,
  Ticket,
} from 'lucide-react';
import type {
  CategoryRecord,
  OrderRecord,
  OrderStatus,
  Product,
  ProductCategory,
  StoreSettings,
} from '../../types';
import { formatTRY } from '../../lib/firebase';
import { ProductVisual } from '../ProductVisual';

export type OverviewTargetSection =
  | 'orders'
  | 'returns'
  | 'products'
  | 'product-analytics'
  | 'categories'
  | 'inventory'
  | 'reviews'
  | 'support'
  | 'women-applications'
  | 'coupons'
  | 'storefront-settings'
  | 'seo'
  | 'insights';

type PeriodKey = 'today' | '7d' | '30d' | 'all';
type RecentOrderFilter = 'all' | 'Hazırlanıyor' | 'Kargoda';
type BreakdownTab = 'categories' | 'channels';

const PERIOD_OPTIONS: Array<{ key: PeriodKey; label: string }> = [
  { key: 'today', label: 'Bugün' },
  { key: '7d', label: '7 Gün' },
  { key: '30d', label: '30 Gün' },
  { key: 'all', label: 'Tümü' },
];

const STATUS_PIPELINE_META: Array<{
  status: OrderStatus;
  label: string;
  barClass: string;
  textClass: string;
}> = [
  {
    status: 'Hazırlanıyor',
    label: 'Hazırlanıyor',
    barClass: 'bg-[#D97706]',
    textClass: 'text-[#D97706]',
  },
  {
    status: 'Kargoda',
    label: 'Kargoda',
    barClass: 'bg-[#EA580C]',
    textClass: 'text-[#EA580C]',
  },
  {
    status: 'Teslim Edildi',
    label: 'Teslim Edildi',
    barClass: 'bg-[#16A34A]',
    textClass: 'text-[#16A34A]',
  },
  {
    status: 'İptal Edildi',
    label: 'İptal',
    barClass: 'bg-[#94A3B8]',
    textClass: 'text-[#8C2F2F]',
  },
];

function getOrderStatusColor(status: OrderStatus): string {
  switch (status) {
    case 'Teslim Edildi':
      return 'text-[#16A34A]';
    case 'Kargoda':
      return 'text-[#EA580C]';
    case 'İptal Edildi':
      return 'text-[#8C2F2F]';
    default:
      return 'text-[#D97706]';
  }
}

function formatShortDate(date: Date | null | undefined): string {
  if (!date) return '—';
  return date.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCompactTRY(amount: number): string {
  if (amount >= 10000) {
    return `₺${(amount / 1000).toFixed(1).replace('.', ',')}b`;
  }
  return `₺${Math.round(amount).toLocaleString('tr-TR')}`;
}

interface AdminOverviewSectionProps {
  products: Product[];
  categories: CategoryRecord[];
  orders: OrderRecord[];
  totalOrdersCount: number;
  ordersLoading: boolean;
  ordersLoaded: boolean;
  catalogSynced: boolean;
  seeding: boolean;
  reviewSeedMissingUsers?: number;
  reviewSeedMissingReviews?: number;
  syncingReviews?: boolean;
  reviewSyncProgress?: string;
  pendingReviewsCount: number;
  openSupportCount: number;
  womenPendingCount: number;
  storeSettings?: StoreSettings;
  onRefreshData: () => void;
  onSeedCatalog: () => void;
  onSyncReviewsAndCustomers?: () => void;
  onOpenNewProduct: () => void;
  onEditProduct: (product: Product) => void;
  onOpenOrderDetail: (orderId: string) => void;
  onOpenOrdersWithStatus: (status: 'Tümü' | OrderStatus) => void;
  onOpenProductsWithCategory: (category: 'Tümü' | ProductCategory) => void;
  onNavigate: (section: OverviewTargetSection) => void;
}

export function AdminOverviewSection({
  products,
  categories,
  orders,
  totalOrdersCount,
  ordersLoading,
  ordersLoaded,
  catalogSynced,
  seeding,
  reviewSeedMissingUsers = 0,
  reviewSeedMissingReviews = 0,
  syncingReviews = false,
  reviewSyncProgress = '',
  pendingReviewsCount,
  openSupportCount,
  womenPendingCount,
  storeSettings,
  onRefreshData,
  onSeedCatalog,
  onSyncReviewsAndCustomers,
  onOpenNewProduct,
  onEditProduct,
  onOpenOrderDetail,
  onOpenOrdersWithStatus,
  onOpenProductsWithCategory,
  onNavigate,
}: AdminOverviewSectionProps) {
  const [period, setPeriod] = useState<PeriodKey>('all');
  const [recentOrderFilter, setRecentOrderFilter] = useState<RecentOrderFilter>('all');
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('categories');

  // Filter orders by selected time period
  const periodOrders = useMemo(() => {
    if (period === 'all') return orders;
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff =
      period === 'today'
        ? startOfToday.getTime()
        : period === '7d'
          ? now - 7 * 86_400_000
          : now - 30 * 86_400_000;

    return orders.filter((o) => (o.createdAt ? o.createdAt.getTime() >= cutoff : false));
  }, [orders, period]);

  // Core KPI & chart calculations for the selected period
  const analytics = useMemo(() => {
    const validOrders = periodOrders.filter((o) => o.status !== 'İptal Edildi');
    const cancelledOrders = periodOrders.filter((o) => o.status === 'İptal Edildi');
    const revenue = validOrders.reduce((sum, o) => sum + o.total, 0);
    const avgOrder = validOrders.length > 0 ? revenue / validOrders.length : 0;
    const cancelRate =
      periodOrders.length > 0 ? (cancelledOrders.length / periodOrders.length) * 100 : 0;

    const statusCounts: Record<OrderStatus, number> = {
      Hazırlanıyor: 0,
      Kargoda: 0,
      'Teslim Edildi': 0,
      'İptal Edildi': 0,
    };
    for (const o of periodOrders) {
      statusCounts[o.status] = (statusCounts[o.status] ?? 0) + 1;
    }

    // Chronological trend points (oldest -> newest)
    const chronologicalValid = [...validOrders].sort(
      (a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0),
    );
    const bucketMap = new Map<string, { label: string; value: number; count: number }>();
    for (const o of chronologicalValid) {
      if (!o.createdAt) continue;
      const bucketKey =
        period === 'today'
          ? `${String(o.createdAt.getHours()).padStart(2, '0')}:00`
          : `${o.createdAt.getFullYear()}-${String(o.createdAt.getMonth() + 1).padStart(2, '0')}-${String(o.createdAt.getDate()).padStart(2, '0')}`;
      const label =
        period === 'today'
          ? `${String(o.createdAt.getHours()).padStart(2, '0')}:00`
          : o.createdAt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
      const prev = bucketMap.get(bucketKey) ?? { label, value: 0, count: 0 };
      bucketMap.set(bucketKey, {
        label,
        value: prev.value + o.total,
        count: prev.count + 1,
      });
    }
    const trend = Array.from(bucketMap.values()).slice(-12);
    const maxTrend = Math.max(1, ...trend.map((pt) => pt.value));

    // City breakdown
    const cityMap = new Map<string, { count: number; total: number }>();
    for (const o of validOrders) {
      const city = (o.shippingCity || 'Belirtilmemiş').trim();
      const prev = cityMap.get(city) ?? { count: 0, total: 0 };
      cityMap.set(city, { count: prev.count + 1, total: prev.total + o.total });
    }
    const topCities = Array.from(cityMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 5);

    // Payment method breakdown
    const paymentMap = new Map<string, number>();
    for (const o of validOrders) {
      paymentMap.set(o.paymentMethod, (paymentMap.get(o.paymentMethod) ?? 0) + 1);
    }
    const paymentBreakdown = Array.from(paymentMap.entries())
      .map(([method, count]) => ({
        method,
        count,
        pct: validOrders.length > 0 ? Math.round((count / validOrders.length) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    return {
      totalCount: periodOrders.length,
      validCount: validOrders.length,
      cancelledCount: cancelledOrders.length,
      revenue,
      avgOrder,
      cancelRate,
      statusCounts,
      trend,
      maxTrend,
      topCities,
      paymentBreakdown,
    };
  }, [periodOrders, period]);

  // Inventory & catalog health (always real-time across all products)
  const catalogHealth = useMemo(() => {
    const activeCount = products.filter((p) => p.active).length;
    const outOfStock = products.filter((p) => p.stock <= 0);
    const criticalOnly = products.filter((p) => p.stock > 0 && p.stock <= 10);
    const lowStock = [...outOfStock, ...criticalOnly].sort((a, b) => a.stock - b.stock);
    const totalInventoryValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);
    const costTracked = products.filter(
      (p) => typeof p.costPrice === 'number' && p.costPrice > 0 && p.price > 0,
    );
    const avgGrossMarginPct =
      costTracked.length > 0
        ? costTracked.reduce((sum, p) => sum + ((p.price - (p.costPrice ?? 0)) / p.price) * 100, 0) /
          costTracked.length
        : null;

    const catOrder = categories.map((c) => c.name);
    for (const p of products) {
      if (p.category && !catOrder.includes(p.category)) {
        catOrder.push(p.category);
      }
    }
    const categorySummary = catOrder
      .map((name) => {
        const items = products.filter((p) => p.category === name);
        const stockSum = items.reduce((s, p) => s + p.stock, 0);
        return { name, count: items.length, stockSum };
      })
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
    const maxCatCount = Math.max(1, ...categorySummary.map((c) => c.count));

    return {
      activeCount,
      outOfStockCount: outOfStock.length,
      criticalOnlyCount: criticalOnly.length,
      lowStock,
      totalInventoryValue,
      costTrackedCount: costTracked.length,
      avgGrossMarginPct,
      categorySummary,
      maxCatCount,
    };
  }, [products, categories]);

  // Real-time global pending counts (not limited by period filter)
  const globalPendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'Hazırlanıyor').length,
    [orders],
  );
  const globalShippedOrders = useMemo(
    () => orders.filter((o) => o.status === 'Kargoda').length,
    [orders],
  );
  const openReturnsCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.returnStatus &&
          (o.returnStatus === 'İade Talep Edildi' ||
            o.returnStatus === 'İnceleniyor' ||
            o.returnStatus === 'İade Onaylandı'),
      ).length,
    [orders],
  );

  // Recent orders filtered by quick inline tab
  const visibleRecentOrders = useMemo(() => {
    const list =
      recentOrderFilter === 'all'
        ? orders
        : orders.filter((o) => o.status === recentOrderFilter);
    return list.slice(0, 6);
  }, [orders, recentOrderFilter]);

  const actionQueueItems = [
    {
      key: 'pending-orders',
      label: 'Hazırlanacak Sipariş',
      count: globalPendingOrders,
      hint: globalPendingOrders > 0 ? 'Kargoya hazırlanıyor' : 'Bekleyen yok',
      icon: ShoppingBag,
      onClick: () => onOpenOrdersWithStatus('Hazırlanıyor'),
    },
    {
      key: 'open-returns',
      label: 'Açık İade Talebi',
      count: openReturnsCount,
      hint: openReturnsCount > 0 ? 'RMA işlemi bekliyor' : 'Açık iade yok',
      icon: RotateCcw,
      onClick: () => onNavigate('returns'),
    },
    {
      key: 'low-stock',
      label: 'Kritik / Tükenen Stok',
      count: catalogHealth.lowStock.length,
      hint:
        catalogHealth.outOfStockCount > 0
          ? `${catalogHealth.outOfStockCount} ürün tükendi`
          : catalogHealth.lowStock.length > 0
            ? '10 adet ve altı'
            : 'Stoklar yeterli',
      icon: Boxes,
      onClick: () => onNavigate('inventory'),
    },
    {
      key: 'reviews',
      label: 'Onay Bekleyen Yorum',
      count: pendingReviewsCount,
      hint: pendingReviewsCount > 0 ? 'İnceleme bekliyor' : 'Tümü incelendi',
      icon: MessageSquareText,
      onClick: () => onNavigate('reviews'),
    },
    {
      key: 'support',
      label: 'Açık Destek Talebi',
      count: openSupportCount,
      hint: openSupportCount > 0 ? 'Yanıt bekliyor' : 'Açık talep yok',
      icon: Headphones,
      onClick: () => onNavigate('support'),
    },
    {
      key: 'women',
      label: 'Kadın Emeği Başvurusu',
      count: womenPendingCount,
      hint: womenPendingCount > 0 ? 'Yeni başvuru var' : 'Yeni başvuru yok',
      icon: HandHeart,
      onClick: () => onNavigate('women-applications'),
    },
  ];

  const totalActionCount = actionQueueItems.reduce((sum, item) => sum + item.count, 0);
  const periodLabel = PERIOD_OPTIONS.find((p) => p.key === period)?.label ?? 'Tümü';
  const effectiveOrderTotal = Math.max(totalOrdersCount, orders.length);

  return (
    <div className="space-y-7">
      {/* Sync warning banner if initial seed hasn't been persisted */}
      {!catalogSynced && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-5 py-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F172A]">
              Başlangıç kataloğu henüz veritabanına aktarılmadı
            </p>
            <p className="text-xs text-[#475569]">
              Ürünleri kalıcı olarak düzenlemek ve siparişlerle eşleştirmek için kataloğu veritabanına
              aktarın.
            </p>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={onSeedCatalog}
            className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {seeding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Veritabanına Aktar
          </button>
        </div>
      )}

      {/* Sync banner for demo/local reviews and customer accounts */}
      {onSyncReviewsAndCustomers && (reviewSeedMissingUsers > 0 || reviewSeedMissingReviews > 0) && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] px-5 py-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F172A]">
              Yorumlar ve müşteri profilleri sisteme işlenmeye hazır
            </p>
            <p className="text-xs text-[#475569] tabular-nums">
              {reviewSeedMissingUsers > 0 ? `${reviewSeedMissingUsers} müşteri hesabı` : ''}
              {reviewSeedMissingUsers > 0 && reviewSeedMissingReviews > 0 ? ' ve ' : ''}
              {reviewSeedMissingReviews > 0 ? `${reviewSeedMissingReviews} ürün yorumu` : ''}{' '}
              admin panelinde gerçek kayıt olarak görünmesi için veritabanına aktarılabilir.
              {reviewSyncProgress ? ` (${reviewSyncProgress})` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={syncingReviews}
            onClick={onSyncReviewsAndCustomers}
            className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {syncingReviews && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {syncingReviews ? 'Aktarılıyor…' : 'Yorum & Müşterileri İşle'}
          </button>
        </div>
      )}

      {/* BAND 1: Period Control & 4 Primary KPIs */}
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#64748B]">
            <span>
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {effectiveOrderTotal}
              </span>{' '}
              sipariş
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {products.length}
              </span>{' '}
              ürün
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                {categories.length}
              </span>{' '}
              kategori
            </span>
            {storeSettings && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  Ücretsiz kargo: {formatTRY(storeSettings.freeShippingThreshold)}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <div
              role="group"
              aria-label="Zaman aralığı seçimi"
              className="inline-flex items-center gap-0.5 p-1 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]"
            >
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setPeriod(opt.key)}
                  aria-pressed={period === opt.key}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    period === opt.key
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onRefreshData}
              disabled={ordersLoading}
              aria-label="Verileri yenile"
              className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">Yenile</span>
            </button>
          </div>
        </div>

        {/* Clean Single-Row 4-KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0]">
          <button
            type="button"
            onClick={() => onOpenOrdersWithStatus('Tümü')}
            className="p-5 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer space-y-1.5"
          >
            <p className="text-xs font-medium text-[#64748B]">
              Net Ciro <span className="text-[#94A3B8]">· {periodLabel}</span>
            </p>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] tracking-tight">
              {formatTRY(analytics.revenue)}
            </p>
            <p className="text-xs text-[#64748B] tabular-nums">
              {analytics.validCount} geçerli sipariş · Ort. {formatTRY(analytics.avgOrder)}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenOrdersWithStatus('Tümü')}
            className="p-5 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer space-y-1.5"
          >
            <p className="text-xs font-medium text-[#64748B]">
              Sipariş Sayısı <span className="text-[#94A3B8]">· {periodLabel}</span>
            </p>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] tracking-tight">
              {analytics.totalCount}
            </p>
            <p className="text-xs text-[#64748B] tabular-nums">
              <span className={globalPendingOrders > 0 ? 'text-[#EA580C] font-medium' : ''}>
                {globalPendingOrders} hazırlanıyor
              </span>{' '}
              · {globalShippedOrders} kargoda
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenProductsWithCategory('Tümü')}
            className="p-5 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer space-y-1.5"
          >
            <p className="text-xs font-medium text-[#64748B]">Aktif Katalog</p>
            <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] tracking-tight">
              {catalogHealth.activeCount}
              <span className="text-sm font-normal text-[#64748B]"> / {products.length}</span>
            </p>
            <p className="text-xs text-[#64748B] tabular-nums">
              {catalogHealth.avgGrossMarginPct !== null
                ? `Ort. marj: %${catalogHealth.avgGrossMarginPct.toFixed(1)} · ${formatTRY(catalogHealth.totalInventoryValue)}`
                : `Envanter değeri: ${formatTRY(catalogHealth.totalInventoryValue)}`}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="p-5 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer space-y-1.5"
          >
            <p className="text-xs font-medium text-[#64748B]">Stok Takibi</p>
            <p
              className={`font-mono text-2xl font-semibold tabular-nums tracking-tight ${
                catalogHealth.lowStock.length > 0 ? 'text-[#EA580C]' : 'text-[#16A34A]'
              }`}
            >
              {catalogHealth.lowStock.length}
            </p>
            <p className="text-xs text-[#64748B] tabular-nums">
              {catalogHealth.outOfStockCount > 0 ? (
                <span className="text-[#8C2F2F] font-medium">
                  {catalogHealth.outOfStockCount} tükendi
                </span>
              ) : (
                'Tükenen yok'
              )}{' '}
              · {catalogHealth.criticalOnlyCount} kritik (≤10)
            </p>
          </button>
        </div>
      </div>

      {/* BAND 2: Action Required Queue */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#0F172A]">Bekleyen İşlemler</h2>
          <p className="text-xs text-[#64748B] tabular-nums">
            {totalActionCount > 0
              ? `Toplam ${totalActionCount} kayıt ilgi bekliyor`
              : 'Tüm operasyonlar güncel'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden divide-y xl:divide-y-0 sm:divide-x divide-[#E2E8F0]">
          {actionQueueItems.map((item) => {
            const Icon = item.icon;
            const hasAlert = item.count > 0;
            return (
              <button
                key={item.key}
                type="button"
                onClick={item.onClick}
                className="p-4 text-left hover:bg-[#F8FAFC] transition-colors cursor-pointer flex flex-col justify-between gap-2 group"
              >
                <div className="flex items-center justify-between gap-2">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      hasAlert ? 'text-[#EA580C]' : 'text-[#64748B]'
                    }`}
                  />
                  <span
                    className={`font-mono text-lg font-semibold tabular-nums ${
                      hasAlert ? 'text-[#EA580C]' : 'text-[#64748B]'
                    }`}
                  >
                    {item.count}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] group-hover:text-[#EA580C] transition-colors truncate">
                    {item.label}
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 truncate">{item.hint}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* BAND 3: Sales Trend + Store Breakdown (8 / 4 Split) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Revenue Trend & Order Status Pipeline */}
        <div className="xl:col-span-8 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] p-5 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[#0F172A]">Satış Trendi</h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  {period === 'today'
                    ? 'Bugünkü saatlik sipariş cirosu'
                    : `${periodLabel} dönemine ait günlük ciro dağılımı`}
                </p>
              </div>
              <div className="text-xs text-[#64748B] tabular-nums">
                İptal oranı:{' '}
                <span className="font-mono font-semibold text-[#0F172A]">
                  %{analytics.cancelRate.toFixed(1)}
                </span>
                <span aria-hidden="true"> · </span>
                Teslim:{' '}
                <span className="font-mono font-semibold text-[#16A34A]">
                  {analytics.statusCounts['Teslim Edildi']}
                </span>
              </div>
            </div>

            {ordersLoading && !ordersLoaded ? (
              <div className="h-44 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Satış verileri yükleniyor...
              </div>
            ) : analytics.trend.length === 0 ? (
              <div className="h-44 flex flex-col items-center justify-center text-center gap-1.5 border border-dashed border-[#E2E8F0] rounded-lg px-4">
                <p className="text-sm font-medium text-[#0F172A]">
                  Seçili dönemde sipariş verisi bulunamadı
                </p>
                <p className="text-xs text-[#64748B]">
                  Farklı bir zaman aralığı seçebilir veya yeni siparişler geldikçe grafiği
                  izleyebilirsiniz.
                </p>
                {period !== 'all' && orders.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPeriod('all')}
                    className="mt-1 text-xs font-medium text-[#EA580C] hover:underline cursor-pointer"
                  >
                    Tüm siparişleri göster
                  </button>
                )}
              </div>
            ) : (
              <div className="h-48 flex items-end gap-2 sm:gap-3 pt-4 border-b border-[#E2E8F0] pb-2">
                {analytics.trend.map((pt, idx) => {
                  const heightPct = Math.max(8, Math.round((pt.value / analytics.maxTrend) * 100));
                  return (
                    <div
                      key={`${pt.label}-${idx}`}
                      className="flex-1 min-w-0 flex flex-col items-center justify-end h-full gap-1.5 group"
                      title={`${pt.label}: ${formatTRY(pt.value)} (${pt.count} sipariş)`}
                    >
                      <span className="text-[10px] font-mono text-[#64748B] group-hover:text-[#0F172A] tabular-nums truncate max-w-full transition-colors">
                        {formatCompactTRY(pt.value)}
                      </span>
                      <div className="w-full flex-1 flex items-end justify-center">
                        <div
                          className="w-full max-w-[36px] rounded-t-md bg-[#EA580C]/80 group-hover:bg-[#EA580C] transition-colors"
                          style={{ height: `${heightPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-[#64748B] tabular-nums truncate max-w-full">
                        {pt.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Order Status Distribution Bar */}
          <div className="space-y-2.5 pt-2 border-t border-[#E2E8F0]">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#0F172A]">Sipariş Durum Dağılımı</span>
              <span className="text-[#64748B] font-mono tabular-nums">
                {analytics.totalCount} sipariş
              </span>
            </div>

            {analytics.totalCount > 0 ? (
              <div className="h-2 w-full rounded-full bg-[#F1F5F9] overflow-hidden flex">
                {STATUS_PIPELINE_META.map((st) => {
                  const count = analytics.statusCounts[st.status];
                  if (count <= 0) return null;
                  const widthPct = (count / analytics.totalCount) * 100;
                  return (
                    <div
                      key={st.status}
                      className={`${st.barClass} h-full transition-all`}
                      style={{ width: `${widthPct}%` }}
                      title={`${st.label}: ${count}`}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="h-2 w-full rounded-full bg-[#F1F5F9]" />
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              {STATUS_PIPELINE_META.map((st) => {
                const count = analytics.statusCounts[st.status];
                const pct =
                  analytics.totalCount > 0 ? Math.round((count / analytics.totalCount) * 100) : 0;
                return (
                  <button
                    key={st.status}
                    type="button"
                    onClick={() => onOpenOrdersWithStatus(st.status)}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg hover:bg-[#F8FAFC] transition-colors cursor-pointer text-left"
                  >
                    <span className={`text-xs font-medium ${st.textClass} truncate`}>
                      {st.label}
                    </span>
                    <span className="font-mono text-xs tabular-nums text-[#0F172A] font-semibold shrink-0">
                      {count}
                      <span className="text-[#64748B] font-normal"> (%{pct})</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Reference Panel: Categories / Cities & Payments */}
        <div className="xl:col-span-4 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#0F172A]">Mağaza Dağılımı</h2>
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => setBreakdownTab('categories')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    breakdownTab === 'categories'
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Kategoriler
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('channels')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    breakdownTab === 'channels'
                      ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Şehir &amp; Ödeme
                </button>
              </div>
            </div>

            {breakdownTab === 'categories' ? (
              <div className="space-y-3">
                {catalogHealth.categorySummary.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-6 text-center">
                    Henüz kategori verisi yok.
                  </p>
                ) : (
                  catalogHealth.categorySummary.map((cat) => {
                    const widthPct = Math.max(
                      8,
                      Math.round((cat.count / catalogHealth.maxCatCount) * 100),
                    );
                    return (
                      <button
                        key={cat.name}
                        type="button"
                        onClick={() => onOpenProductsWithCategory(cat.name)}
                        className="w-full text-left space-y-1.5 group cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-[#0F172A] group-hover:text-[#EA580C] transition-colors truncate">
                            {cat.name}
                          </span>
                          <span className="font-mono text-[11px] text-[#64748B] tabular-nums shrink-0">
                            {cat.count} ürün · {cat.stockSum} stok
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#0F172A]/75 group-hover:bg-[#EA580C] transition-colors"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mb-2.5">
                    <MapPin className="w-3.5 h-3.5 text-[#64748B]" />
                    En Çok Sipariş Alan Şehirler
                  </p>
                  {analytics.topCities.length === 0 ? (
                    <p className="text-xs text-[#64748B]">Seçili dönemde şehir verisi yok.</p>
                  ) : (
                    <ul className="space-y-2 text-xs">
                      {analytics.topCities.map(([city, info]) => (
                        <li key={city} className="flex items-center justify-between gap-2">
                          <span className="text-[#0F172A] font-medium truncate">{city}</span>
                          <span className="font-mono text-[#64748B] tabular-nums shrink-0">
                            {info.count} · {formatTRY(info.total)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="border-t border-[#E2E8F0] pt-3.5">
                  <p className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 mb-2.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#64748B]" />
                    Ödeme Yöntemleri
                  </p>
                  {analytics.paymentBreakdown.length === 0 ? (
                    <p className="text-xs text-[#64748B]">Seçili dönemde ödeme verisi yok.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {analytics.paymentBreakdown.map((item) => (
                        <div key={item.method} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[#334155] font-medium truncate">
                              {item.method}
                            </span>
                            <span className="font-mono text-[#64748B] tabular-nums shrink-0">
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
            )}
          </div>

          <div className="pt-3 border-t border-[#E2E8F0] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                onNavigate(breakdownTab === 'categories' ? 'categories' : 'orders')
              }
              className="text-xs font-medium text-[#EA580C] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              {breakdownTab === 'categories' ? 'Kategorileri Yönet' : 'Tüm Siparişleri İncele'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] text-[#64748B] tabular-nums">
              {breakdownTab === 'categories' ? `${categories.length} kategori` : periodLabel}
            </span>
          </div>
        </div>
      </div>

      {/* BAND 4: Operational Lists — Recent Orders (7) + Stock Alerts (5) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Recent Orders Table */}
        <div className="xl:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="text-sm font-semibold text-[#0F172A]">Son Siparişler</h2>
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]">
                {(
                  [
                    { id: 'all', label: 'Tümü' },
                    { id: 'Hazırlanıyor', label: 'Hazırlanıyor' },
                    { id: 'Kargoda', label: 'Kargoda' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setRecentOrderFilter(tab.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      recentOrderFilter === tab.id
                        ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenOrdersWithStatus('Tümü')}
              className="text-xs font-medium text-[#EA580C] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Tümünü Yönet
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-x-auto">
            {ordersLoading && !ordersLoaded ? (
              <div className="p-8 flex items-center justify-center gap-2 text-xs text-[#64748B]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Siparişler yükleniyor...
              </div>
            ) : visibleRecentOrders.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#0F172A]">
                  {recentOrderFilter === 'all'
                    ? 'Henüz müşteri siparişi yok'
                    : `"${recentOrderFilter}" durumunda sipariş yok`}
                </p>
                <p className="text-xs text-[#64748B]">
                  Mağazadan yeni sipariş oluşturulduğunda burada anlık olarak görünür.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <th className="py-3 px-4 font-medium">Sipariş</th>
                    <th className="py-3 px-4 font-medium">Müşteri</th>
                    <th className="py-3 px-4 font-medium">Durum</th>
                    <th className="py-3 px-4 font-medium text-right">Tutar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {visibleRecentOrders.map((order) => (
                    <tr
                      key={order.id}
                      onClick={() => onOpenOrderDetail(order.id)}
                      className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="font-mono tabular-nums font-medium text-[#0F172A]">
                          {order.orderNumber}
                        </p>
                        <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          {formatShortDate(order.createdAt)}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#0F172A] truncate max-w-[180px]">
                          {order.customerName}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate max-w-[180px]">
                          {order.shippingCity} · {order.itemCount} ürün
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className={`font-medium ${getOrderStatusColor(order.status)}`}>
                          {order.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-[#0F172A] whitespace-nowrap">
                        {formatTRY(order.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Critical Stock Alerts List */}
        <div className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Stok Uyarıları
              {catalogHealth.lowStock.length > 0 && (
                <span className="ml-1.5 font-mono text-xs font-normal text-[#64748B] tabular-nums">
                  ({catalogHealth.lowStock.length})
                </span>
              )}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-[#EA580C] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Stok Yönetimi
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] divide-y divide-[#E2E8F0]">
            {catalogHealth.lowStock.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <p className="text-sm font-medium text-[#0F172A]">Kritik seviyede ürün yok</p>
                <p className="text-xs text-[#64748B]">
                  Katalogdaki tüm ürünlerin stok adedi 10’un üzerinde.
                </p>
              </div>
            ) : (
              catalogHealth.lowStock.slice(0, 6).map((product) => {
                const isOut = product.stock <= 0;
                return (
                  <div
                    key={product.id}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductVisual
                        imageUrl={product.imageUrl}
                        svgVariant={product.svgVariant}
                        title={product.title}
                        category={product.category}
                        className="w-10 h-10 rounded-lg border border-[#E2E8F0] shrink-0"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#0F172A] truncate">
                          {product.title}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate font-mono tabular-nums">
                          {product.sku} ·{' '}
                          <span
                            className={`font-semibold ${
                              isOut ? 'text-[#8C2F2F]' : 'text-[#D97706]'
                            }`}
                          >
                            {isOut ? 'Tükendi (0)' : `${product.stock} adet`}
                          </span>
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditProduct(product)}
                      className="text-xs font-medium text-[#EA580C] hover:underline shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      Güncelle
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* BAND 5: Compact Quick Shortcuts Row */}
      <div className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs font-medium text-[#64748B]">Hızlı Erişim</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenNewProduct}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Yeni Ürün
          </button>
          <button
            type="button"
            onClick={() => onNavigate('products')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Package className="w-3.5 h-3.5" />
            Ürün Kataloğu
          </button>
          <button
            type="button"
            onClick={() => onNavigate('product-analytics')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Ürün İstatistikleri
          </button>
          <button
            type="button"
            onClick={() => onNavigate('coupons')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Ticket className="w-3.5 h-3.5" />
            Kuponlar
          </button>
          <button
            type="button"
            onClick={() => onNavigate('storefront-settings')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Store className="w-3.5 h-3.5" />
            Vitrin &amp; Kargo
          </button>
          <button
            type="button"
            onClick={() => onNavigate('seo')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            SEO Analizi
          </button>
          <button
            type="button"
            onClick={() => onNavigate('insights')}
            className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Analiz
          </button>
        </div>
      </div>
    </div>
  );
}
