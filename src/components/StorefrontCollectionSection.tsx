import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Heart,
  Leaf,
  Loader2,
  ShoppingBag,
  Snowflake,
  Star,
  Trash2,
  Truck,
} from 'lucide-react';
import type {
  CartItem,
  CategoryRecord,
  Product,
  ProductCategory,
  ProductStatRecord,
} from '../types';
import { formatTRY } from '../lib/firebase';
import {
  buildProductMetricsMap,
  getShowcasePicks,
  SMART_SORT_OPTIONS,
  sortProductsSmartly,
  type ProductMetrics,
  type SmartSortMode,
} from '../lib/smartSort';
import { ProductVisual } from './ProductVisual';
import { isWomenCraftProduct } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import {
  getProductVariantOptions,
  getVariantCompareAtPrice,
  getVariantOption,
} from '../lib/productVariants';
import { LiveViewersIndicator } from './LiveViewersIndicator';
import {
  computeMostViewedDisplayCounts,
  registerMostViewedRanks,
} from '../lib/liveViewers';
import {
  rankPersonalizedProducts,
  type UserAffinityProfile,
} from '../lib/userAffinity';

interface StorefrontCollectionSectionProps {
  products: Product[];
  categories: CategoryRecord[];
  catalogLoading: boolean;
  cart: CartItem[];
  wishlistIds: Set<string>;
  productStatsMap?: Record<string, ProductStatRecord>;
  userAffinity?: UserAffinityProfile;
  onOpenProduct: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onRemoveFromCart: (product: Product) => void;
  onOpenCatalog: (category: 'Tümü' | ProductCategory) => void;
}

const MAX_RECOMMENDATION_ROWS = 2;

function resolveGridColumns(): number {
  if (typeof window === 'undefined') return 5;
  if (window.innerWidth >= 1024) return 5; // lg:grid-cols-5
  if (window.innerWidth >= 768) return 4;  // md:grid-cols-4
  if (window.innerWidth >= 640) return 3;  // sm:grid-cols-3
  return 2;                                 // grid-cols-2
}

export function StorefrontCollectionSection({
  products,
  categories,
  catalogLoading,
  cart,
  wishlistIds,
  productStatsMap,
  userAffinity,
  onOpenProduct,
  onToggleWishlist,
  onAddToCart,
  onRemoveFromCart,
  onOpenCatalog,
}: StorefrontCollectionSectionProps) {
  const [sortMode, setSortMode] = useState<SmartSortMode>('smart');
  const [gridColumns, setGridColumns] = useState<number>(() => resolveGridColumns());
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>(
    {},
  );

  useEffect(() => {
    const syncColumns = () => {
      const cols = resolveGridColumns();
      setGridColumns((prev) => (prev === cols ? prev : cols));
    };
    syncColumns();
    window.addEventListener('resize', syncColumns);
    return () => window.removeEventListener('resize', syncColumns);
  }, []);

  const maxRecommendationItems = gridColumns * MAX_RECOMMENDATION_ROWS;

  const toolbarMenusRef = useRef<HTMLDivElement | null>(null);

  const railViewportRef = useRef<HTMLDivElement | null>(null);
  const railTrackRef = useRef<HTMLDivElement | null>(null);
  const nudgeRafRef = useRef<number | null>(null);
  const nudgeRemainingPxRef = useRef(0);
  const dragStateRef = useRef({
    active: false,
    horizontal: false,
    startX: 0,
    startY: 0,
    lastX: 0,
    halfWidth: 0,
    moved: false,
  });

  const cartQtyByProductVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      const key = `${item.productId}::${item.variant}`;
      map.set(key, (map.get(key) ?? 0) + item.quantity);
    }
    return map;
  }, [cart]);

  const metricsMap = useMemo(
    () => buildProductMetricsMap(products, [], wishlistIds),
    [products, wishlistIds],
  );

  const mostViewedRailRef = useRef<HTMLDivElement | null>(null);
  const [mostViewedCanPrev, setMostViewedCanPrev] = useState(false);
  const [mostViewedCanNext, setMostViewedCanNext] = useState(false);

  const showcasePicks = useMemo(
    () => getShowcasePicks(products, metricsMap, 10),
    [products, metricsMap],
  );

  const mostViewedPicks = useMemo(() => {
    const sellable = products.filter((p) => p.active && p.stock > 0);
    if (sellable.length === 0) return [];

    // 1. Products with real visitor clicks always come first, strictly ranked by real clicks
    const clicked: Product[] = [];
    const fallback: Product[] = [];

    for (const product of sellable) {
      const stat = productStatsMap?.[product.id];
      if (stat && stat.viewCount > 0) {
        clicked.push(product);
      } else {
        fallback.push(product);
      }
    }

    clicked.sort((a, b) => {
      const statA = productStatsMap?.[a.id];
      const statB = productStatsMap?.[b.id];
      const viewDiff = (statB?.viewCount ?? 0) - (statA?.viewCount ?? 0);
      if (viewDiff !== 0) return viewDiff;
      const timeA = statA?.lastViewedAt ? statA.lastViewedAt.getTime() : 0;
      const timeB = statB?.lastViewedAt ? statB.lastViewedAt.getTime() : 0;
      if (timeB !== timeA) return timeB - timeA;
      return (
        (metricsMap.get(b.id)?.popularityScore ?? 0) -
        (metricsMap.get(a.id)?.popularityScore ?? 0)
      );
    });

    if (clicked.length >= 10) {
      return clicked.slice(0, 10);
    }

    // 2. Fill remaining slots up to 10 so "En Çok İncelenenler" is always populated & visible
    fallback.sort((a, b) => {
      const popDiff =
        (metricsMap.get(b.id)?.popularityScore ?? 0) -
        (metricsMap.get(a.id)?.popularityScore ?? 0);
      if (popDiff !== 0) return popDiff;
      return (
        (metricsMap.get(b.id)?.smartScore ?? 0) - (metricsMap.get(a.id)?.smartScore ?? 0)
      );
    });

    return [...clicked, ...fallback].slice(0, 10);
  }, [products, productStatsMap, metricsMap]);

  // Synchronize top-10 ranks with live viewer simulation before computing display counts
  const mostViewedRankKey = useMemo(
    () => mostViewedPicks.map((p) => p.id).join('|'),
    [mostViewedPicks],
  );

  useEffect(() => {
    registerMostViewedRanks(mostViewedPicks.map((p) => p.id));
  }, [mostViewedRankKey, mostViewedPicks]);

  const mostViewedDisplayCounts = useMemo(() => {
    return computeMostViewedDisplayCounts(
      mostViewedPicks.map((product) => ({
        product,
        realViewCount: productStatsMap?.[product.id]?.viewCount ?? 0,
      })),
    );
  }, [mostViewedPicks, productStatsMap]);

  function updateMostViewedScrollButtons() {
    const el = mostViewedRailRef.current;
    if (!el) {
      setMostViewedCanPrev(false);
      setMostViewedCanNext(false);
      return;
    }
    setMostViewedCanPrev(el.scrollLeft > 4);
    setMostViewedCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }

  useEffect(() => {
    updateMostViewedScrollButtons();
    const handleResize = () => updateMostViewedScrollButtons();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [mostViewedPicks.length]);

  function scrollMostViewedRail(direction: 'prev' | 'next') {
    const el = mostViewedRailRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.78));
    el.scrollBy({
      left: direction === 'next' ? step : -step,
      behavior: 'smooth',
    });
  }

  const personalizedResult = useMemo(
    () => rankPersonalizedProducts(products, metricsMap, userAffinity, wishlistIds, cart),
    [products, metricsMap, userAffinity, wishlistIds, cart],
  );

  const filteredAndSortedProducts = useMemo(() => {
    if (sortMode === 'smart') {
      return personalizedResult.products;
    }
    return sortProductsSmartly(products, sortMode, metricsMap, false);
  }, [products, metricsMap, sortMode, personalizedResult.products]);

  const visibleProducts = useMemo(
    () => filteredAndSortedProducts.slice(0, maxRecommendationItems),
    [filteredAndSortedProducts, maxRecommendationItems],
  );

  const activeSortOption =
    SMART_SORT_OPTIONS.find((opt) => opt.id === sortMode) ?? SMART_SORT_OPTIONS[0];

  const smartSortNote = useMemo(() => {
    if (sortMode === 'smart') {
      if (personalizedResult.visitedCount > 0) {
        return 'En çok incelediğiniz ürünler ve benzer marka, tür seçeneklere göre düzenlendi';
      }
      if (personalizedResult.hasPersonalSignals) {
        return 'Favori, kategori ve sepet tercihlerinize benzer ürünlerle düzenlendi';
      }
      return `${categories.length} kategoriden öne çıkan seçki, müşteri puanı ve hasat tazeliğine göre sıralandı`;
    }
    if (sortMode === 'bestsellers') return 'En çok tercih edilen Rize klasiklerine göre sıralandı';
    if (sortMode === 'top-rated') return 'Doğrulanmış müşteri puanı ve yorum sayısına göre sıralandı';
    if (sortMode === 'newest-harvest') return 'Yeni hasat, günlük pişirim ve soğuk zincir ürünleri öncelikli';
    if (sortMode === 'price-asc') return 'Stokta olan ürünler en düşük fiyattan yükseğe sıralandı';
    return 'Stokta olan ürünler en yüksek fiyattan düşüğe sıralandı';
  }, [
    sortMode,
    personalizedResult.visitedCount,
    personalizedResult.hasPersonalSignals,
    categories.length,
  ]);

  // Close open sort dropdown menu on outside click or Escape
  useEffect(() => {
    if (!sortMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (toolbarMenusRef.current && !toolbarMenusRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);

  const vitrinDurationSec = useMemo(
    () => Math.max(36, Math.round(showcasePicks.length * 7.2)),
    [showcasePicks.length],
  );

  // Pause GPU marquee automatically when scrolled out of view or when browser tab is hidden (zero background work, zero React re-renders)
  useEffect(() => {
    const viewport = railViewportRef.current;
    if (!viewport || showcasePicks.length <= 1) return;

    let inView = true;
    let tabVisible = document.visibilityState !== 'hidden';

    const syncPausedAttr = () => {
      viewport.dataset.paused = inView && tabVisible ? 'false' : 'true';
    };

    syncPausedAttr();

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          inView = entry.isIntersecting;
          syncPausedAttr();
        },
        { rootMargin: '80px 0px' },
      );
      observer.observe(viewport);
    }

    const handleVisibilityChange = () => {
      tabVisible = document.visibilityState !== 'hidden';
      syncPausedAttr();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (nudgeRafRef.current !== null) {
        cancelAnimationFrame(nudgeRafRef.current);
        nudgeRafRef.current = null;
      }
    };
  }, [showcasePicks.length]);

  function getVitrinAnimation(): Animation | null {
    const track = railTrackRef.current;
    if (!track || typeof track.getAnimations !== 'function') return null;
    return track.getAnimations()[0] ?? null;
  }

  function shiftVitrinByPx(deltaPx: number, cachedHalfWidth?: number) {
    const track = railTrackRef.current;
    const anim = getVitrinAnimation();
    if (!track || !anim) return false;

    const halfWidth = cachedHalfWidth || track.scrollWidth / 2;
    if (halfWidth <= 0) return false;

    const durationMs = vitrinDurationSec * 1000;
    const deltaMs = (deltaPx / halfWidth) * durationMs;
    const currentMs = typeof anim.currentTime === 'number' ? anim.currentTime : Number(anim.currentTime ?? 0);
    const wrappedMs = (((currentMs + deltaMs) % durationMs) + durationMs) % durationMs;
    anim.currentTime = wrappedMs;
    return true;
  }

  function scrollRail(direction: 'prev' | 'next') {
    const viewport = railViewportRef.current;
    const track = railTrackRef.current;
    if (!viewport || !track) return;

    const step = Math.min(460, Math.max(220, Math.round(viewport.clientWidth * 0.48)));
    const signedStep = direction === 'next' ? step : -step;

    // Fallback when reduced-motion disables the CSS marquee animation
    if (!getVitrinAnimation()) {
      viewport.scrollBy({ left: signedStep, behavior: 'smooth' });
      return;
    }

    const halfWidth = track.scrollWidth / 2;
    if (halfWidth <= 0) return;

    nudgeRemainingPxRef.current += signedStep;
    viewport.dataset.nudging = 'true';

    if (nudgeRafRef.current !== null) return;

    let lastTimestamp = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(48, Math.max(8, now - lastTimestamp));
      lastTimestamp = now;

      const remaining = nudgeRemainingPxRef.current;
      // Exponential ease-out: silky smooth deceleration and handles rapid clicks seamlessly
      const factor = 1 - Math.exp(-dt / 95);
      const stepThisFrame = Math.abs(remaining) < 0.6 ? remaining : remaining * factor;

      nudgeRemainingPxRef.current -= stepThisFrame;
      shiftVitrinByPx(stepThisFrame, halfWidth);

      if (Math.abs(nudgeRemainingPxRef.current) >= 0.6) {
        nudgeRafRef.current = requestAnimationFrame(tick);
      } else {
        nudgeRemainingPxRef.current = 0;
        nudgeRafRef.current = null;
        if (railViewportRef.current) {
          railViewportRef.current.dataset.nudging = 'false';
        }
      }
    };

    nudgeRafRef.current = requestAnimationFrame(tick);
  }

  function handleVitrinTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (e.touches.length !== 1) return;
    const track = railTrackRef.current;
    const viewport = railViewportRef.current;
    if (!track || !viewport || !getVitrinAnimation()) return;

    const touch = e.touches[0];
    dragStateRef.current = {
      active: true,
      horizontal: false,
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      halfWidth: track.scrollWidth / 2,
      moved: false,
    };
    viewport.dataset.dragging = 'true';
  }

  function handleVitrinTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    const state = dragStateRef.current;
    if (!state.active || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const totalDx = touch.clientX - state.startX;
    const totalDy = touch.clientY - state.startY;

    if (!state.horizontal) {
      if (Math.abs(totalDy) > Math.abs(totalDx) && Math.abs(totalDy) > 8) {
        // User is vertically scrolling the page — release immediately
        state.active = false;
        if (railViewportRef.current) {
          railViewportRef.current.dataset.dragging = 'false';
        }
        return;
      }
      if (Math.abs(totalDx) > 6) {
        state.horizontal = true;
        state.moved = true;
      }
    }

    if (state.horizontal) {
      const dx = touch.clientX - state.lastX;
      state.lastX = touch.clientX;
      shiftVitrinByPx(-dx, state.halfWidth);
    }
  }

  function handleVitrinTouchEnd() {
    if (!dragStateRef.current.active) return;
    dragStateRef.current.active = false;
    if (railViewportRef.current) {
      railViewportRef.current.dataset.dragging = 'false';
    }
  }

  function renderDeliveryLine(product: Product, metrics?: ProductMetrics) {
    const isRizespor = product.category === 'Rizespor';
    if (metrics?.isFreeShipping) {
      return (
        <span
          title="Kargo Bedava"
          className={`inline-flex items-center gap-1 text-[11px] font-medium min-w-0 max-w-full ${
            isRizespor ? 'text-[#86EFAC]' : 'text-[#EA580C]'
          }`}
        >
          <Truck className="w-3 h-3 shrink-0" />
          <span className="truncate min-w-0">Kargo Bedava</span>
        </span>
      );
    }
    if (product.category === 'Peynir & Tereyağı') {
      return (
        <span
          title="Soğuk zincir teslimat"
          className="inline-flex items-center gap-1 text-[11px] text-[#475569] min-w-0 max-w-full"
        >
          <Snowflake className="w-3 h-3 text-[#EA580C] shrink-0" />
          <span className="truncate min-w-0">Soğuk zincir teslimat</span>
        </span>
      );
    }
    if (product.category === 'Taze Meyve') {
      return (
        <span
          title="Dalından günlük hasat"
          className="inline-flex items-center gap-1 text-[11px] text-[#475569] min-w-0 max-w-full"
        >
          <Leaf className="w-3 h-3 text-[#16A34A] shrink-0" />
          <span className="truncate min-w-0">Dalından günlük hasat</span>
        </span>
      );
    }
    if (product.category === 'Yöresel Tatlı & Fırın') {
      return (
        <span
          title="Günlük taze pişirim"
          className="inline-flex items-center gap-1 text-[11px] text-[#475569] min-w-0 max-w-full"
        >
          <Clock className="w-3 h-3 text-[#EA580C] shrink-0" />
          <span className="truncate min-w-0">Günlük taze pişirim</span>
        </span>
      );
    }
    return (
      <span
        title="12:00’den önce verilen siparişler bugün kargoda"
        className={`inline-flex items-center gap-1 text-[11px] min-w-0 max-w-full ${
          isRizespor ? 'text-white/85' : 'text-[#475569]'
        }`}
      >
        <Truck
          className={`w-3 h-3 shrink-0 ${
            isRizespor ? 'text-[#93C5FD]' : 'text-[#64748B]'
          }`}
        />
        <span className="truncate min-w-0">12:00’den önce bugün kargoda</span>
      </span>
    );
  }

  function renderProductCard(
    product: Product,
    compactRail = false,
    keyPrefix = '',
    popularityMeta?: { viewCount: number; rank: number },
  ) {
    const wishlisted = wishlistIds.has(product.id);
    const metrics = metricsMap.get(product.id);
    const variantOptions = getProductVariantOptions(product);
    const storedVariant = selectedVariantByProduct[product.id];
    const selectedVariant =
      storedVariant && variantOptions.some((o) => o.label === storedVariant)
        ? storedVariant
        : variantOptions[0]?.label || 'Standart';
    const selectedOption = getVariantOption(product, selectedVariant);
    const activePrice = selectedOption.price;
    const activeStock = selectedOption.stock;
    const activeCompareAt = getVariantCompareAtPrice(product, selectedVariant);
    const inCartQty = cartQtyByProductVariant.get(`${product.id}::${selectedVariant}`) ?? 0;
    const avgFormatted = (metrics?.avgRating ?? 4.8).toFixed(1).replace('.', ',');
    const reviewCount = metrics?.reviewCount ?? 4;
    const isRizespor = product.category === 'Rizespor';
    const isWomenCraft = isWomenCraftProduct(product);
    const isMostViewedRail = Boolean(popularityMeta);

    if (isRizespor) {
      return (
        <article
          key={
            isMostViewedRail
              ? `mv-${product.id}`
              : compactRail
                ? `${keyPrefix}rail-${product.id}`
                : product.id
          }
          className={`group rizespor-card-unified border rounded-xl flex flex-col min-w-0 ${
            isMostViewedRail
              ? 'w-[192px] sm:w-[222px] lg:w-[234px] shrink-0 snap-start'
              : compactRail
                ? 'vitrin-marquee-card w-[192px] sm:w-[222px] lg:w-[234px] shrink-0'
                : ''
          }`}
        >
          {/* Seamless Woven Çaykur Rizespor Çubuklu Jersey Photo Stage */}
          <div className="p-2.5 sm:p-3">
            <div className="relative rounded-lg overflow-hidden bg-[#FFFFFF] keep-light rizespor-photo-frame">
              <button
                type="button"
                onClick={() => onOpenProduct(product)}
                className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EFAC]"
              >
                <ProductVisual
                  imageUrl={product.imageUrl}
                  svgVariant={product.svgVariant}
                  title={product.title}
                  category={product.category}
                  size="card"
                  priority={compactRail}
                  className="aspect-square w-full"
                />
              </button>

              {popularityMeta ? (
                <span className="rizespor-badge absolute top-2 left-2 px-2 py-0.5 rounded font-mono text-[10px] font-semibold tabular-nums tracking-tight pointer-events-none">
                  #{popularityMeta.rank}
                </span>
              ) : (
                product.badge && (
                  <span className="rizespor-badge absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-medium tracking-tight max-w-[calc(100%-3rem)] truncate pointer-events-none">
                    {product.badge}
                  </span>
                )
              )}

              {isWomenCraft && (
                <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
              )}

              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                aria-pressed={wishlisted}
                className={`rizespor-heart-btn absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
                  wishlisted
                    ? 'text-[#00703C] dark:text-[#4ADE80]'
                    : 'text-[#334155] dark:text-[#E2E8F0] hover:text-[#004B9B] dark:hover:text-[#60A5FA]'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
              </button>
            </div>
          </div>

          {/* Unified Rizespor Çubuklu Reading & Action Panel */}
          <div className="rizespor-panel-jersey flex-1 flex flex-col justify-between p-2.5 sm:p-3 pb-3 sm:pb-3.5 min-w-0">
            <div className="min-w-0">
              <p className="text-[11px] text-white/75 mb-1 flex items-center gap-1.5 min-w-0">
                <span className="font-semibold text-white shrink-0">Rizeden</span>
                <span aria-hidden="true" className="text-white/55 shrink-0">·</span>
                <span className="font-semibold text-[#86EFAC] truncate min-w-0">
                  {product.category}
                </span>
              </p>

              <button
                type="button"
                onClick={() => onOpenProduct(product)}
                className="text-left block w-full cursor-pointer"
              >
                <h3 className="font-display text-[13px] sm:text-sm font-medium text-white leading-snug line-clamp-2 min-h-[2.4rem] transition-colors group-hover:text-[#BBF7D0]">
                  {product.title}
                </h3>
              </button>

              <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[11px] min-w-0 overflow-hidden">
                <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                  <span
                    className="inline-flex items-center gap-0.5 text-[#FBBF24] shrink-0"
                    aria-hidden="true"
                  >
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`w-3 h-3 ${
                          star <= Math.round(metrics?.avgRating ?? 5)
                            ? 'fill-current'
                            : 'text-white/30'
                        }`}
                      />
                    ))}
                  </span>
                  <span className="font-semibold tabular-nums text-white shrink-0">{avgFormatted}</span>
                  <span className="text-white/75 tabular-nums truncate">({reviewCount})</span>
                </div>
                {activeStock > 0 && (
                  <LiveViewersIndicator product={product} variant="card" tone="rizespor" />
                )}
              </div>

              <div className="mt-1.5 min-h-[1.1rem] min-w-0 flex items-center overflow-hidden">
                {popularityMeta ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#BBF7D0] tabular-nums min-w-0 max-w-full">
                    <Eye className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {popularityMeta.viewCount.toLocaleString('tr-TR')} kez incelendi
                    </span>
                  </span>
                ) : (
                  renderDeliveryLine(product, metrics)
                )}
              </div>
            </div>

            <div className="pt-2.5 mt-2.5 border-t border-white/20 space-y-2 min-w-0">
              {variantOptions.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {variantOptions.slice(0, 3).map((opt) => {
                    const isPicked = opt.label === selectedVariant;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedVariantByProduct((prev) => ({
                            ...prev,
                            [product.id]: opt.label,
                          }));
                        }}
                        aria-pressed={isPicked}
                        title={`${opt.label} — ${formatTRY(opt.price)}`}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                          opt.stock <= 0 ? 'opacity-55' : ''
                        } ${
                          isPicked
                            ? 'border-[#86EFAC] bg-[#00944E]/60 text-white font-semibold'
                            : 'border-white/25 bg-white/10 text-white/85 hover:border-white/50 hover:bg-white/20'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-baseline justify-between gap-2 min-w-0">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <span className="font-mono text-[15px] sm:text-base font-bold tabular-nums text-white shrink-0">
                    {formatTRY(activePrice)}
                  </span>
                  {activeCompareAt && activeCompareAt > activePrice && (
                    <span className="font-mono text-[10px] text-white/55 line-through tabular-nums">
                      {formatTRY(activeCompareAt)}
                    </span>
                  )}
                </div>
                {variantOptions.length <= 1 && (
                  <span className="text-[11px] text-white/75 truncate min-w-0 flex-1 text-right">
                    {selectedVariant}
                  </span>
                )}
              </div>

              {inCartQty > 0 && activeStock > 0 ? (
                <div className="flex items-stretch gap-1.5">
                  <button
                    type="button"
                    onClick={() => onAddToCart(product, selectedVariant, 1)}
                    className="flex-1 min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap rizespor-btn-jersey-active"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums truncate">
                      Sepette ({inCartQty})<span className="hidden sm:inline"> · +1</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveFromCart(product)}
                    aria-label={`${product.title} ürününü sepetten kaldır`}
                    title="Sepetten kaldır"
                    className="w-9 shrink-0 rounded-xl border border-white/30 bg-white/12 text-white/95 hover:bg-[#DC2626] hover:border-[#FCA5A5] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={activeStock <= 0}
                  onClick={() => onAddToCart(product, selectedVariant, 1)}
                  className="w-full min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap rizespor-btn-jersey"
                >
                  {activeStock <= 0 ? (
                    <span className="truncate">Tükendi</span>
                  ) : (
                    <>
                      <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Sepete Ekle</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        </article>
      );
    }

    return (
      <article
        key={
          isMostViewedRail
            ? `mv-${product.id}`
            : compactRail
              ? `${keyPrefix}rail-${product.id}`
              : product.id
        }
        className={`group border rounded-xl flex flex-col justify-between transition-[border-color,box-shadow] duration-200 min-w-0 overflow-hidden bg-[#FFFFFF] border-[#E2E8F0] p-2.5 sm:p-3 hover:border-[#EA580C]/55 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.16)] ${
          isMostViewedRail
            ? 'w-[192px] sm:w-[222px] lg:w-[234px] shrink-0 snap-start'
            : compactRail
              ? 'vitrin-marquee-card w-[192px] sm:w-[222px] lg:w-[234px] shrink-0'
              : ''
        }`}
      >
        <div className="min-w-0">
          {/* Square Product Image + Corner Heart & Single Subtle Tag */}
          <div className="relative mb-2.5 rounded-lg overflow-hidden bg-[#F8FAFC] ring-1 ring-inset ring-transparent transition-shadow duration-200 group-hover:ring-[#EA580C]/20">
            <button
              type="button"
              onClick={() => onOpenProduct(product)}
              className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            >
              <ProductVisual
                imageUrl={product.imageUrl}
                svgVariant={product.svgVariant}
                title={product.title}
                category={product.category}
                size="card"
                priority={compactRail}
                className="aspect-square w-full"
              />
            </button>

            {popularityMeta ? (
              <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/85 text-[#FFFFFF] font-mono text-[10px] font-semibold tabular-nums tracking-tight pointer-events-none">
                #{popularityMeta.rank}
              </span>
            ) : (
              product.badge && (
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/82 text-[#FFFFFF] text-[10px] font-medium tracking-tight max-w-[calc(100%-3rem)] truncate pointer-events-none">
                  {product.badge}
                </span>
              )
            )}

            {isWomenCraft && (
              <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
            )}

            <button
              type="button"
              onClick={() => onToggleWishlist(product.id)}
              aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              aria-pressed={wishlisted}
              className={`absolute top-2 right-2 w-8 h-8 rounded-full ${
                compactRail ? 'bg-[#FFFFFF]/95' : 'bg-[#FFFFFF]/92 backdrop-blur-xs'
              } border border-[#E2E8F0] shadow-xs flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
                wishlisted
                  ? 'text-[#EA580C]'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Quiet Unboxed Brand & Category Metadata */}
          <p className="text-[11px] text-[#64748B] truncate mb-1">
            <span className="font-semibold text-[#0F172A]">Rizeden</span>
            <span aria-hidden="true"> · </span>
            <span>{product.category}</span>
          </p>

          {/* 2-Line Product Title */}
          <button
            type="button"
            onClick={() => onOpenProduct(product)}
            className="text-left block w-full cursor-pointer"
          >
            <h3 className="font-display text-[13px] sm:text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.4rem] transition-colors group-hover:text-[#EA580C]">
              {product.title}
            </h3>
          </button>

          {/* Hepsiburada-Style Compact Rating Row */}
          <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[11px] min-w-0 overflow-hidden">
            <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
              <span className="inline-flex items-center gap-0.5 text-[#EA580C] shrink-0" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((star) => (
                  <Star
                    key={star}
                    className={`w-3 h-3 ${
                      star <= Math.round(metrics?.avgRating ?? 5)
                        ? 'fill-current'
                        : 'text-[#CBD5E1]'
                    }`}
                  />
                ))}
              </span>
              <span className="font-semibold tabular-nums text-[#0F172A] shrink-0">{avgFormatted}</span>
              <span className="text-[#64748B] tabular-nums truncate">({reviewCount})</span>
            </div>
            {activeStock > 0 && (
              <LiveViewersIndicator product={product} variant="card" tone="default" />
            )}
          </div>

          {/* Delivery / Freshness Signal or Real View Count */}
          <div className="mt-1.5 min-h-[1.1rem] min-w-0 flex items-center overflow-hidden">
            {popularityMeta ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#C2410C] dark:text-[#FDBA74] tabular-nums min-w-0 max-w-full">
                <Eye className="w-3 h-3 shrink-0 text-[#EA580C] dark:text-[#FB923C]" />
                <span className="truncate">
                  {popularityMeta.viewCount.toLocaleString('tr-TR')} kez incelendi
                </span>
              </span>
            ) : (
              renderDeliveryLine(product, metrics)
            )}
          </div>
        </div>

        {/* Price Baseline & Theme-Matched CTA */}
        <div className="pt-2.5 mt-2.5 border-t border-[#E2E8F0] space-y-2 min-w-0">
          {variantOptions.length > 1 && (
            <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {variantOptions.slice(0, 3).map((opt) => {
                const isPicked = opt.label === selectedVariant;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedVariantByProduct((prev) => ({
                        ...prev,
                        [product.id]: opt.label,
                      }));
                    }}
                    aria-pressed={isPicked}
                    title={`${opt.label} — ${formatTRY(opt.price)}`}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border ${
                      opt.stock <= 0 ? 'opacity-55' : ''
                    } ${
                      isPicked
                        ? 'border-[#EA580C] bg-[#FFF7ED] text-[#C2410C] font-semibold'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="font-mono text-[15px] sm:text-base font-bold tabular-nums text-[#0F172A] shrink-0">
                {formatTRY(activePrice)}
              </span>
              {activeCompareAt && activeCompareAt > activePrice && (
                <span className="font-mono text-[10px] text-[#94A3B8] line-through tabular-nums">
                  {formatTRY(activeCompareAt)}
                </span>
              )}
            </div>
            {variantOptions.length <= 1 && (
              <span className="text-[11px] text-[#64748B] truncate min-w-0 flex-1 text-right">
                {selectedVariant}
              </span>
            )}
          </div>

          {inCartQty > 0 && activeStock > 0 ? (
            <div className="flex items-stretch gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => onAddToCart(product, selectedVariant, 1)}
                className="flex-1 min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap btn-primary"
              >
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums truncate">
                  Sepette ({inCartQty})<span className="hidden sm:inline"> · +1</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveFromCart(product)}
                aria-label={`${product.title} ürününü sepetten kaldır`}
                title="Sepetten kaldır"
                className="w-9 shrink-0 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:border-[#DC2626] hover:text-white dark:border-[#7F1D1D]/70 dark:bg-[#2A1416] dark:text-[#FCA5A5] dark:hover:bg-[#DC2626] dark:hover:border-[#DC2626] dark:hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={activeStock <= 0}
              onClick={() => onAddToCart(product, selectedVariant, 1)}
              className="w-full min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap btn-outline-accent"
            >
              {activeStock <= 0 ? (
                <span className="truncate">Tükendi</span>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Sepete Ekle</span>
                </>
              )}
            </button>
          )}
        </div>
      </article>
    );
  }

  if (catalogLoading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#475569]">
        <Loader2 className="w-4 h-4 animate-spin text-[#EA580C]" />
        Yöresel ürünler yükleniyor...
      </div>
    );
  }

  if (products.length === 0) {
    return (
      <div className="py-16 text-center rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] space-y-3">
        <p className="font-display text-xl text-[#0F172A]">Ürün bulunamadı</p>
        <p className="text-sm text-[#475569]">Şu anda listelenecek aktif ürün bulunmuyor.</p>
      </div>
    );
  }

  const hasMoreInCatalog = filteredAndSortedProducts.length > visibleProducts.length;

  return (
    <div className="space-y-8">
      {/* Module 1: Hepsiburada-Style "Süper Vitrin" Horizontal Showcase Shelf */}
      {showcasePicks.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A]">
                  Süper Vitrin
                </h2>
                <span className="text-xs text-[#64748B]">
                  Her kategoriden öne çıkan Rize seçkisi
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenCatalog('Tümü')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] hover:text-[#C2410C] transition-colors cursor-pointer whitespace-nowrap px-2 py-1"
              >
                <span>Tümünü Gör</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              <div className="hidden sm:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollRail('prev')}
                  disabled={showcasePicks.length <= 1}
                  aria-label="Vitrinde önceki ürünler"
                  className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollRail('next')}
                  disabled={showcasePicks.length <= 1}
                  aria-label="Vitrinde sonraki ürünler"
                  className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div
            ref={railViewportRef}
            aria-label="Öne çıkan yöresel ürünler"
            onTouchStart={handleVitrinTouchStart}
            onTouchMove={handleVitrinTouchMove}
            onTouchEnd={handleVitrinTouchEnd}
            onTouchCancel={handleVitrinTouchEnd}
            className={
              showcasePicks.length > 1
                ? 'vitrin-marquee-viewport py-1'
                : 'flex gap-3 sm:gap-3.5 overflow-x-auto pb-2'
            }
          >
            {showcasePicks.length > 1 ? (
              <div
                ref={railTrackRef}
                className="vitrin-marquee-track"
                style={{ '--vitrin-duration': `${vitrinDurationSec}s` } as React.CSSProperties}
              >
                <div className="flex gap-3 sm:gap-3.5 pr-3 sm:pr-3.5 shrink-0">
                  {showcasePicks.map((product) => renderProductCard(product, true, 'a-'))}
                </div>
                <div
                  aria-hidden="true"
                  className="vitrin-marquee-clone flex gap-3 sm:gap-3.5 pr-3 sm:pr-3.5 shrink-0"
                >
                  {showcasePicks.map((product) => renderProductCard(product, true, 'b-'))}
                </div>
              </div>
            ) : (
              showcasePicks.map((product) => renderProductCard(product, true))
            )}
          </div>
        </div>
      )}

      {/* Module 1.5: "En Çok İncelenenler" Always-Visible Shelf (real clicks ranked first, display views synced with live viewers) */}
      {mostViewedPicks.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A]">
                  En Çok İncelenenler
                </h2>
                <span className="text-xs text-[#64748B]">
                  Ziyaretçilerin en sık incelediği stoklu ürünler
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenCatalog('Tümü')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] hover:text-[#C2410C] transition-colors cursor-pointer whitespace-nowrap px-2 py-1"
              >
                <span>Tümünü Gör</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>

              {mostViewedPicks.length > 1 && (
                <div className="hidden sm:flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => scrollMostViewedRail('prev')}
                    disabled={!mostViewedCanPrev}
                    aria-label="En çok incelenenlerde önceki ürünler"
                    className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollMostViewedRail('next')}
                    disabled={!mostViewedCanNext}
                    aria-label="En çok incelenenlerde sonraki ürünler"
                    className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div
            ref={mostViewedRailRef}
            onScroll={updateMostViewedScrollButtons}
            aria-label="En çok incelenen stoklu ürünler"
            className="flex gap-3 sm:gap-3.5 overflow-x-auto pb-1.5 snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {mostViewedPicks.map((product, idx) =>
              renderProductCard(product, false, '', {
                viewCount: mostViewedDisplayCounts[product.id] ?? 140,
                rank: idx + 1,
              }),
            )}
          </div>
        </div>
      )}

      {/* Module 2: "Sana Özel Önerilenler" Personalized 2-Row Discovery Grid */}
      <div className="space-y-4">
        {/* Unified Section Heading & Smart Sort Control */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A]">
                Sana Özel Önerilenler
              </h2>
              <span className="text-xs text-[#64748B] tabular-nums">
                <strong className="font-semibold text-[#0F172A]">
                  {visibleProducts.length}
                </strong>{' '}
                seçkin öneri
              </span>
            </div>
            <p className="text-xs text-[#64748B]">{smartSortNote}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenCatalog('Tümü')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] hover:text-[#C2410C] transition-colors cursor-pointer whitespace-nowrap px-2 py-1"
            >
              <span>Tümünü Gör</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <div ref={toolbarMenusRef} className="relative shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={sortMenuOpen}
                onClick={() => setSortMenuOpen((prev) => !prev)}
                className={`h-9 inline-flex items-center justify-between gap-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  sortMenuOpen || sortMode !== 'smart'
                    ? 'border-[#EA580C]/50 bg-[#FFF7ED] text-[#EA580C]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#CBD5E1]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeSortOption.shortLabel}</span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                    sortMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {sortMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Sıralama seçenekleri"
                  className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_12px_28px_-8px_rgba(15,23,42,0.16)] z-30 p-1.5 space-y-0.5"
                >
                  {SMART_SORT_OPTIONS.map((opt) => {
                    const active = sortMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSortMode(opt.id);
                          setSortMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                            : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Strictly 2-Row Personalized Product Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-3.5">
          {visibleProducts.map((product) => renderProductCard(product, false))}
        </div>

        {/* Compact Catalog Entry Link (keeps homepage strictly 2 rows without expanding) */}
        {hasMoreInCatalog && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() => onOpenCatalog('Tümü')}
              className="btn-outline-accent px-6 py-2.5 text-xs sm:text-sm whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <span>Tüm Ürünleri Katalogda İncele ({filteredAndSortedProducts.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
