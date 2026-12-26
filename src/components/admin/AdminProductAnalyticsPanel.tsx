import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from '../../lib/authClient';
import {
  AlertTriangle,
  BarChart3,
  ExternalLink,
  Eye,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import type {
  AdminRole,
  CategoryRecord,
  Product,
  ProductCategory,
  ProductStatRecord,
} from '../../types';
import { formatTRY } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import {
  fetchAllProductStats,
  resetAllProductStats,
  resetSingleProductStat,
} from '../../lib/productAnalytics';
import { ProductVisual } from '../ProductVisual';

interface AdminProductAnalyticsPanelProps {
  user: User;
  adminRole: AdminRole;
  products: Product[];
  categories: CategoryRecord[];
  onEditProduct: (product: Product) => void;
  onPreviewProduct?: (product: Product) => void;
  onStatsChanged?: () => Promise<void> | void;
}

type AnalyticsSortKey = 'views' | 'cartAdds' | 'conversion' | 'recent' | 'unvisited';
type AnalyticsStockFilter = 'all' | 'in-stock' | 'low-or-out';

interface ProductAnalyticsRow {
  product: Product;
  stat: ProductStatRecord | null;
  viewCount: number;
  cartAddCount: number;
  conversionRate: number;
  lastViewedAt: Date | null;
  homepageRank: number | null;
}

function formatDateTimeTR(date: Date | null): string {
  if (!date) return '—';
  return date.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatPercentTR(rate: number): string {
  return `%${rate.toFixed(1).replace('.', ',')}`;
}

export function AdminProductAnalyticsPanel({
  user,
  adminRole,
  products,
  categories,
  onEditProduct,
  onPreviewProduct,
  onStatsChanged,
}: AdminProductAnalyticsPanelProps) {
  const [statsMap, setStatsMap] = useState<Record<string, ProductStatRecord>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Tümü' | ProductCategory>('Tümü');
  const [stockFilter, setStockFilter] = useState<AnalyticsStockFilter>('all');
  const [sortKey, setSortKey] = useState<AnalyticsSortKey>('views');

  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [confirmSingleProduct, setConfirmSingleProduct] = useState<Product | null>(null);
  const [confirmBulkReset, setConfirmBulkReset] = useState(false);
  const [bulkResetting, setBulkResetting] = useState(false);

  const canResetStats = adminRole === 'super_admin' || adminRole === 'catalog';

  const loadStats = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const loaded = await fetchAllProductStats(300);
      setStatsMap(loaded);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? 'Ürün istatistikleri yüklenemedi. Lütfen tekrar deneyin.'
          : 'Ürün istatistikleri yüklenemedi.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  // Determine exact top-10 homepage "En Çok İncelenenler" rank for sellable products
  const homepageRankById = useMemo(() => {
    const eligible = products
      .filter((p) => {
        if (!p.active || p.stock <= 0) return false;
        const stat = statsMap[p.id];
        return Boolean(stat && stat.viewCount > 0);
      })
      .sort((a, b) => {
        const statA = statsMap[a.id];
        const statB = statsMap[b.id];
        const diff = (statB?.viewCount ?? 0) - (statA?.viewCount ?? 0);
        if (diff !== 0) return diff;
        const timeA = statA?.lastViewedAt ? statA.lastViewedAt.getTime() : 0;
        const timeB = statB?.lastViewedAt ? statB.lastViewedAt.getTime() : 0;
        return timeB - timeA;
      })
      .slice(0, 10);

    const map = new Map<string, number>();
    eligible.forEach((p, idx) => map.set(p.id, idx + 1));
    return map;
  }, [products, statsMap]);

  const allRows = useMemo<ProductAnalyticsRow[]>(() => {
    return products.map((product) => {
      const stat = statsMap[product.id] ?? null;
      const viewCount = stat?.viewCount ?? 0;
      const cartAddCount = stat?.cartAddCount ?? 0;
      const conversionRate =
        viewCount > 0 ? Math.min(100, (cartAddCount / viewCount) * 100) : 0;
      return {
        product,
        stat,
        viewCount,
        cartAddCount,
        conversionRate,
        lastViewedAt: stat?.lastViewedAt ?? null,
        homepageRank: homepageRankById.get(product.id) ?? null,
      };
    });
  }, [products, statsMap, homepageRankById]);

  const kpis = useMemo(() => {
    let totalViews = 0;
    let totalCartAdds = 0;
    let visitedProductCount = 0;
    let outOfStockPopularCount = 0;

    for (const row of allRows) {
      totalViews += row.viewCount;
      totalCartAdds += row.cartAddCount;
      if (row.viewCount > 0) {
        visitedProductCount += 1;
        if (row.product.stock <= 0 || !row.product.active) {
          outOfStockPopularCount += 1;
        }
      }
    }

    const avgConversion =
      totalViews > 0 ? Math.min(100, (totalCartAdds / totalViews) * 100) : 0;

    return {
      totalViews,
      totalCartAdds,
      avgConversion,
      visitedProductCount,
      homepageShownCount: homepageRankById.size,
      outOfStockPopularCount,
    };
  }, [allRows, homepageRankById.size]);

  const maxViews = useMemo(
    () => Math.max(1, ...allRows.map((r) => r.viewCount)),
    [allRows],
  );

  const categoryNames = useMemo(() => {
    const names = new Set<string>(categories.map((c) => c.name));
    products.forEach((p) => {
      if (p.category) names.add(p.category);
    });
    return Array.from(names);
  }, [categories, products]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return allRows
      .filter((row) => {
        if (categoryFilter !== 'Tümü' && row.product.category !== categoryFilter) {
          return false;
        }
        if (stockFilter === 'in-stock' && (!row.product.active || row.product.stock <= 0)) {
          return false;
        }
        if (stockFilter === 'low-or-out' && row.product.stock > 10) {
          return false;
        }
        if (sortKey === 'unvisited' && row.viewCount > 0) {
          return false;
        }
        if (q) {
          const hay = `${row.product.title} ${row.product.category} ${row.product.sku}`.toLocaleLowerCase(
            'tr-TR',
          );
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortKey === 'cartAdds') {
          return b.cartAddCount - a.cartAddCount || b.viewCount - a.viewCount;
        }
        if (sortKey === 'conversion') {
          return b.conversionRate - a.conversionRate || b.viewCount - a.viewCount;
        }
        if (sortKey === 'recent') {
          const tA = a.lastViewedAt ? a.lastViewedAt.getTime() : 0;
          const tB = b.lastViewedAt ? b.lastViewedAt.getTime() : 0;
          return tB - tA || b.viewCount - a.viewCount;
        }
        if (sortKey === 'unvisited') {
          return b.product.stock - a.product.stock || a.product.title.localeCompare(b.product.title, 'tr');
        }
        return (
          b.viewCount - a.viewCount ||
          b.cartAddCount - a.cartAddCount ||
          a.product.title.localeCompare(b.product.title, 'tr')
        );
      });
  }, [allRows, categoryFilter, stockFilter, sortKey, searchQuery]);

  const nonZeroStatProductIds = useMemo(
    () =>
      Object.values(statsMap)
        .filter((s) => s.viewCount > 0 || s.cartAddCount > 0)
        .map((s) => s.productId),
    [statsMap],
  );

  async function handleConfirmSingleReset() {
    if (!confirmSingleProduct || !canResetStats) return;
    const target = confirmSingleProduct;
    setBusyProductId(target.id);
    setErrorMsg('');
    setFeedback('');
    try {
      await resetSingleProductStat(target.id);
      setStatsMap((prev) => {
        const existing = prev[target.id];
        if (!existing) return prev;
        return {
          ...prev,
          [target.id]: {
            ...existing,
            viewCount: 0,
            cartAddCount: 0,
            updatedAt: new Date(),
          },
        };
      });
      await logAdminAction(user, {
        action: 'product_stats_reset',
        targetType: 'productStat',
        targetId: target.id,
        summary: `"${target.title}" ürününün ziyaret ve sepet istatistikleri sıfırlandı.`,
      });
      setFeedback(`"${target.title}" ürününün istatistikleri sıfırlandı.`);
      await onStatsChanged?.();
    } catch {
      setErrorMsg('İstatistik sıfırlanırken bir hata oluştu.');
    } finally {
      setBusyProductId(null);
      setConfirmSingleProduct(null);
    }
  }

  async function handleConfirmBulkReset() {
    if (!canResetStats || nonZeroStatProductIds.length === 0) return;
    setBulkResetting(true);
    setErrorMsg('');
    setFeedback('');
    try {
      const count = await resetAllProductStats(nonZeroStatProductIds);
      setStatsMap((prev) => {
        const next: Record<string, ProductStatRecord> = {};
        const now = new Date();
        for (const [id, rec] of Object.entries(prev)) {
          next[id] = {
            ...rec,
            viewCount: 0,
            cartAddCount: 0,
            updatedAt: now,
          };
        }
        return next;
      });
      await logAdminAction(user, {
        action: 'product_stats_bulk_reset',
        targetType: 'productStat',
        targetId: 'all',
        summary: `Toplam ${count} ürünün ziyaret ve sepete ekleme sayaçları sıfırlandı.`,
      });
      setFeedback(`${count} ürünün tüm istatistikleri sıfırlandı.`);
      await onStatsChanged?.();
    } catch {
      setErrorMsg('Toplu sıfırlama sırasında bir hata oluştu.');
    } finally {
      setBulkResetting(false);
      setConfirmBulkReset(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Feedback / Error Notices */}
      {feedback && (
        <div className="px-4 py-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] text-[#166534] text-xs font-medium flex items-center justify-between gap-3">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-[#166534]/80 hover:text-[#166534] font-semibold cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-xs font-medium flex items-center justify-between gap-3">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-[#991B1B]/80 hover:text-[#991B1B] font-semibold cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Toplam Ürün İncelenmesi</span>
            <Eye className="w-4 h-4 text-[#EA580C]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {loading ? '—' : kpis.totalViews.toLocaleString('tr-TR')}
          </p>
          <p className="text-[11px] text-[#64748B] tabular-nums">
            {kpis.visitedProductCount} / {products.length} ürün en az 1 kez incelendi
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Toplam Sepete Ekleme</span>
            <ShoppingBag className="w-4 h-4 text-[#16A34A]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {loading ? '—' : kpis.totalCartAdds.toLocaleString('tr-TR')}
          </p>
          <p className="text-[11px] text-[#64748B]">
            Mağaza genelindeki gerçek sepete ekleme tıklamaları
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Sepete Dönüşüm Oranı</span>
            <TrendingUp className="w-4 h-4 text-[#0284C7]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {loading ? '—' : formatPercentTR(kpis.avgConversion)}
          </p>
          <p className="text-[11px] text-[#64748B]">
            İncelenen ürünlerin sepete eklenme oranı
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#64748B]">
            <span>Ana Sayfa Vitrin Rafı</span>
            <BarChart3 className="w-4 h-4 text-[#EA580C]" />
          </div>
          <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {loading ? '—' : `${kpis.homepageShownCount} / 10`}
          </p>
          <p className="text-[11px] text-[#64748B]">
            {kpis.homepageShownCount >= 10
              ? 'İlk 10 sıranın tamamı gerçek tıklamalardan'
              : kpis.homepageShownCount > 0
                ? 'İlk sıralar gerçek tıklamalardan, kalanlar otomatik vitrinden'
                : 'Raf her zaman açık; gerçek tıklamalar geldikçe başa geçer'}
          </p>
        </div>
      </div>

      {/* Out-of-Stock Popularity Opportunity Alert */}
      {!loading && kpis.outOfStockPopularCount > 0 && (
        <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#92400E]">
            <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0" />
            <span>
              Tıklama alan <strong className="font-semibold tabular-nums">{kpis.outOfStockPopularCount}</strong>{' '}
              ürün şu an stok dışı veya pasif olduğu için ana sayfadaki "En Çok İncelenenler" rafında
              gösterilmiyor. Stok güncelleyerek tekrar satışa açabilirsiniz.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStockFilter('low-or-out')}
            className="text-xs font-semibold text-[#B45309] hover:underline cursor-pointer whitespace-nowrap"
          >
            Stok Dışı Olanları Filtrele
          </button>
        </div>
      )}

      {/* Filter, Sort & Action Bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ürün adı, kategori veya SKU ara..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
              />
            </div>

            <select
              aria-label="Kategori filtresi"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'Tümü' | ProductCategory)}
              className="px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] focus:outline-none focus:border-[#EA580C] cursor-pointer"
            >
              <option value="Tümü">Tüm Kategoriler</option>
              {categoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Sıralama ölçütü"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as AnalyticsSortKey)}
              className="px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] focus:outline-none focus:border-[#EA580C] cursor-pointer"
            >
              <option value="views">En Çok İncelenen</option>
              <option value="cartAdds">En Çok Sepete Eklenen</option>
              <option value="conversion">En Yüksek Dönüşüm (%)</option>
              <option value="recent">Son İncelenen</option>
              <option value="unvisited">Henüz İncelenmeyenler</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadStats()}
              disabled={loading}
              className="h-8 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </button>

            {canResetStats && nonZeroStatProductIds.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmBulkReset(true)}
                disabled={bulkResetting}
                className="h-8 px-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-xs font-medium text-[#DC2626] hover:bg-[#DC2626] hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Tümünü Sıfırla
              </button>
            )}
          </div>
        </div>

        {/* Segmented Stock Filter Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9]">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F1F5F9]">
            {(
              [
                { id: 'all', label: 'Tüm Ürünler' },
                { id: 'in-stock', label: 'Satışa Hazır (Stokta)' },
                { id: 'low-or-out', label: 'Kritik & Tükendi' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStockFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  stockFilter === opt.id
                    ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-[11px] text-[#64748B] tabular-nums">
            {filteredRows.length} ürün listeleniyor · Aynı oturumda 5 dk içinde tekrar tıklamalar tek sayılır
          </span>
        </div>
      </div>

      {/* Main Analytics Table */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-12 rounded-lg bg-[#F8FAFC] border border-[#F1F5F9] animate-pulse"
              />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <Eye className="w-7 h-7 text-[#94A3B8] mx-auto" />
            <p className="text-sm font-semibold text-[#0F172A]">Eşleşen ürün istatistiği bulunamadı</p>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Arama ve filtre kriterlerinizi temizleyebilir veya ziyaretçiler mağazada ürünleri
              inceledikçe canlı sıralamayı buradan takip edebilirsiniz.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-semibold text-[#64748B]">
                  <th className="py-3 px-4 w-12">#</th>
                  <th className="py-3 px-4">Ürün</th>
                  <th className="py-3 px-4 whitespace-nowrap">Vitrin &amp; Stok</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">İncelenme</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Sepete Ekleme</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Dönüşüm</th>
                  <th className="py-3 px-4 whitespace-nowrap">Son İnceleme</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {filteredRows.map((row, index) => {
                  const barPct =
                    row.viewCount > 0 ? Math.max(4, Math.round((row.viewCount / maxViews) * 100)) : 0;
                  const isResetting = busyProductId === row.product.id;

                  return (
                    <tr
                      key={row.product.id}
                      className="hover:bg-[#F8FAFC] transition-colors"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums text-[#64748B] font-semibold">
                        {index + 1}
                      </td>

                      <td className="py-3 px-4 min-w-[230px]">
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductVisual
                            imageUrl={row.product.imageUrl}
                            svgVariant={row.product.svgVariant}
                            title={row.product.title}
                            category={row.product.category}
                            className="w-10 h-10 rounded-lg border border-[#E2E8F0] shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-medium text-[#0F172A] truncate max-w-[260px]">
                              {row.product.title}
                            </p>
                            <p className="text-[11px] text-[#64748B] truncate tabular-nums">
                              {row.product.category} · {formatTRY(row.product.price)}
                              {!row.product.fromFirestore && ' · Senkronize Değil'}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="space-y-0.5">
                          {row.homepageRank ? (
                            <p className="text-[11px] font-semibold text-[#16A34A] tabular-nums">
                              Ana Sayfada #{row.homepageRank}
                            </p>
                          ) : !row.product.active ? (
                            <p className="text-[11px] font-medium text-[#64748B]">Pasif Ürün</p>
                          ) : row.product.stock <= 0 ? (
                            <p className="text-[11px] font-semibold text-[#DC2626]">Tükendi</p>
                          ) : row.viewCount === 0 ? (
                            <p className="text-[11px] text-[#94A3B8]">Henüz tıklanmadı</p>
                          ) : (
                            <p className="text-[11px] text-[#64748B]">İlk 10 dışında</p>
                          )}
                          <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
                            Stok: {row.product.stock}
                          </p>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap min-w-[140px]">
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                            {row.viewCount.toLocaleString('tr-TR')}
                          </span>
                          <div className="w-24 h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#EA580C] transition-all duration-300"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F172A] font-medium whitespace-nowrap">
                        {row.cartAddCount.toLocaleString('tr-TR')}
                      </td>

                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={
                            row.viewCount === 0
                              ? 'text-[#94A3B8]'
                              : row.conversionRate >= 10
                                ? 'text-[#16A34A] font-semibold'
                                : 'text-[#475569]'
                          }
                        >
                          {row.viewCount > 0 ? formatPercentTR(row.conversionRate) : '—'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                        {formatDateTimeTR(row.lastViewedAt)}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {onPreviewProduct && (
                            <button
                              type="button"
                              onClick={() => onPreviewProduct(row.product)}
                              title="Ürünü mağazada önizle (sayaca eklenmez)"
                              aria-label={`${row.product.title} ürününü önizle`}
                              className="w-7 h-7 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onEditProduct(row.product)}
                            title="Ürünü düzenle"
                            aria-label={`${row.product.title} ürününü düzenle`}
                            className="w-7 h-7 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:border-[#EA580C] hover:text-[#EA580C] inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>

                          {canResetStats && (row.viewCount > 0 || row.cartAddCount > 0) && (
                            <button
                              type="button"
                              disabled={isResetting}
                              onClick={() => setConfirmSingleProduct(row.product)}
                              title="Bu ürünün istatistiklerini sıfırla"
                              aria-label={`${row.product.title} istatistiklerini sıfırla`}
                              className="w-7 h-7 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50"
                            >
                              {isResetting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Single-Product Reset Confirmation Modal */}
      {confirmSingleProduct && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-single-stat-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-4 shadow-xl">
            <div className="space-y-1">
              <h3 id="reset-single-stat-title" className="text-sm font-semibold text-[#0F172A]">
                Ürün İstatistiğini Sıfırla
              </h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                <strong className="text-[#0F172A]">{confirmSingleProduct.title}</strong> ürününün
                gerçek incelenme ve sepete ekleme sayaçları sıfırlanacak; ana sayfadaki "En Çok
                İncelenenler" rafındaki önceliği kalkacaktır.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmSingleProduct(null)}
                className="btn-secondary px-4 py-2 text-xs"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={Boolean(busyProductId)}
                onClick={() => void handleConfirmSingleReset()}
                className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {busyProductId ? 'Sıfırlanıyor...' : 'Evet, Sıfırla'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Reset Confirmation Modal */}
      {confirmBulkReset && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-all-stats-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-4 shadow-xl">
            <div className="space-y-1">
              <h3 id="reset-all-stats-title" className="text-sm font-semibold text-[#0F172A]">
                Tüm Ürün İstatistiklerini Sıfırla
              </h3>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Kayıtlı{' '}
                <strong className="text-[#0F172A] tabular-nums">
                  {nonZeroStatProductIds.length} ürünün
                </strong>{' '}
                tüm gerçek ziyaret ve sepete ekleme sayaçları sıfırlanacak. Ana sayfadaki "En Çok
                İncelenenler" rafı görünür kalmaya devam eder; yeni tıklamalar geldikçe üst sıralar
                tekrar güncellenir.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmBulkReset(false)}
                className="btn-secondary px-4 py-2 text-xs"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={bulkResetting}
                onClick={() => void handleConfirmBulkReset()}
                className="px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {bulkResetting ? 'Sıfırlanıyor...' : 'Tümünü Sıfırla'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
