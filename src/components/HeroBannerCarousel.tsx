import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Apple,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Truck,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { CartItem, HeroSlideSetting, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { formatTRY } from '../lib/firebase';
import {
  getProductVariantOptions,
  getVariantCompareAtPrice,
  getVariantOption,
} from '../lib/productVariants';
import { ProductVisual } from './ProductVisual';
import { LiveViewersIndicator } from './LiveViewersIndicator';

export interface BannerSlide {
  id: number;
  kicker: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  icon: LucideIcon;
  iconKey: HeroSlideSetting['iconKey'];
  actionType: 'scroll' | 'product' | 'category' | 'advisor';
  targetId?: string;
  targetCategory?: ProductCategory;
}

const SLIDES: BannerSlide[] = [
  {
    id: 1,
    kicker: 'Rize Yaylalarından · %100 Doğal',
    title: '%100 Doğal, Katkısız Üretim',
    subtitle:
      'Anzer yayla balı, köy tereyağı, kolot peyniri ve ilk hasat çay doğrudan Rize üreticisinden sofranıza.',
    imageUrl: '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    ctaLabel: 'Ürünleri Keşfet',
    icon: BadgeCheck,
    iconKey: 'badge',
    actionType: 'scroll',
  },
  {
    id: 2,
    kicker: 'Taze Teslimat · Soğuk Zincir',
    title: 'Peynir ve Tereyağında Soğuk Zincir',
    subtitle:
      'Tüm süt ürünleri özel yalıtımlı kutuda ve buz akülü paketleme ile tazeliğini koruyarak kapınıza ulaşır.',
    imageUrl: '/src/assets/images/banner_cold_chain_1798115928316.jpg',
    ctaLabel: 'Peynir & Tereyağı',
    icon: Snowflake,
    iconKey: 'snowflake',
    actionType: 'category',
    targetCategory: 'Peynir & Tereyağı',
  },
  {
    id: 3,
    kicker: 'Ücretsiz Kargo · ₺1.500 ve Üzeri',
    title: '₺1.500+ Tüm Siparişlerde Ücretsiz Kargo',
    subtitle:
      'Türkiye’nin dört bir yanına özenle hazırlanmış, darbe korumalı ve hızlı kargo avantajı.',
    imageUrl: '/src/assets/images/banner_free_shipping_1798115927099.jpg',
    ctaLabel: 'Alışverişe Başla',
    icon: Truck,
    iconKey: 'truck',
    actionType: 'scroll',
  },
  {
    id: 4,
    kicker: 'Rize Bahçelerinden · Dalından Taze',
    title: 'Mandalina, Kivi ve Taze Rize Meyveleri',
    subtitle:
      'Derepazarı mandalinası, Pazar kivisi, İkizdere likapası ve karayemiş havalandırmalı kasalarda kapınızda.',
    imageUrl: '/src/assets/images/rize_fresh_mandarin_kiwi_1798154253677.jpg',
    ctaLabel: 'Taze Meyveleri Gör',
    icon: Apple,
    iconKey: 'apple',
    actionType: 'category',
    targetCategory: 'Taze Meyve',
  },
  {
    id: 5,
    kicker: 'Yeşil-Mavi Tutku · Forma Hariç Aksesuarlar',
    title: 'Rizespor Taraftar Köşesi',
    subtitle:
      'Tribün atkısı, kışlık bere-boyunluk, seramik kupa, Atmaca anahtarlık ve bayrak seçkisiyle Rize ruhu hep yanınızda.',
    imageUrl: '/src/assets/images/rizespor_scarf_beanie_1798154255092.jpg',
    ctaLabel: 'Rizespor Ürünleri',
    icon: Flag,
    iconKey: 'flag',
    actionType: 'category',
    targetCategory: 'Rizespor',
  },
];

const ICON_MAP: Record<HeroSlideSetting['iconKey'], LucideIcon> = {
  badge: BadgeCheck,
  snowflake: Snowflake,
  truck: Truck,
  apple: Apple,
  flag: Flag,
  sparkles: Sparkles,
};

const AUTO_ADVANCE_MS = 6800;
const SWIPE_THRESHOLD_PX = 42;

interface HeroBannerCarouselProps {
  slides?: HeroSlideSetting[];
  products?: Product[];
  cart?: CartItem[];
  freeShippingThreshold?: number;
  onSlideAction: (slide: BannerSlide) => void;
  onOpenProduct?: (product: Product) => void;
  onAddToCart?: (product: Product, variant: string, quantity?: number) => void;
  onBuyNow?: (product: Product, variant: string, quantity?: number) => void;
  onOpenAdvisor?: () => void;
}

function getShortChapterLabel(slide: BannerSlide): string {
  if (slide.targetCategory) return slide.targetCategory;
  if (slide.iconKey === 'truck') return 'Ücretsiz Kargo';
  if (slide.iconKey === 'snowflake') return 'Soğuk Zincir';
  if (slide.iconKey === 'apple') return 'Taze Meyve';
  if (slide.iconKey === 'flag') return 'Rizespor';
  const words = slide.title.replace(/^%100\s+/i, '').split(/\s+/).filter(Boolean);
  return words.slice(0, 2).join(' ') || `Kampanya ${slide.id}`;
}

function pickSpotlightProducts(slide: BannerSlide, products: Product[]): Product[] {
  const inStock = products.filter((p) => p.active && p.stock > 0);
  const pool = inStock.length > 0 ? inStock : products.filter((p) => p.active);
  if (pool.length === 0) return [];

  const chosen: Product[] = [];
  const seen = new Set<string>();
  const add = (p: Product | undefined) => {
    if (!p || seen.has(p.id) || chosen.length >= 3) return;
    seen.add(p.id);
    chosen.push(p);
  };

  if (slide.targetId) {
    add(pool.find((p) => p.id === slide.targetId));
  }

  if (slide.targetCategory) {
    const sameCat = pool
      .filter((p) => p.category === slide.targetCategory)
      .sort((a, b) => Number(b.featured) - Number(a.featured) || b.price - a.price);
    sameCat.slice(0, 3).forEach(add);
  } else if (slide.iconKey === 'truck') {
    const highValue = [...pool].sort(
      (a, b) =>
        Number(b.featured) - Number(a.featured) ||
        Math.abs(a.price - 1500) - Math.abs(b.price - 1500),
    );
    highValue.slice(0, 3).forEach(add);
  } else {
    const featured = pool.filter((p) => p.featured);
    const categoriesUsed = new Set<string>();
    for (const p of featured) {
      if (chosen.length >= 3) break;
      if (!categoriesUsed.has(p.category)) {
        categoriesUsed.add(p.category);
        add(p);
      }
    }
    featured.forEach(add);
  }

  pool.forEach(add);
  return chosen;
}

export function HeroBannerCarousel({
  slides,
  products = [],
  cart = [],
  freeShippingThreshold = FREE_SHIPPING_THRESHOLD,
  onSlideAction,
  onOpenProduct,
  onAddToCart,
  onBuyNow,
  onOpenAdvisor,
}: HeroBannerCarouselProps) {
  const effectiveSlides: BannerSlide[] = useMemo(
    () =>
      slides && slides.length > 0
        ? slides.map((s) => ({
            id: s.id,
            kicker: s.kicker,
            title: s.title,
            subtitle: s.subtitle,
            imageUrl: s.imageUrl,
            ctaLabel: s.ctaLabel,
            icon: ICON_MAP[s.iconKey] || BadgeCheck,
            iconKey: s.iconKey,
            actionType: s.actionType,
            targetCategory: s.targetCategory,
          }))
        : SLIDES,
    [slides],
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<Record<string, string>>(
    {},
  );
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  const safeIndex = activeIndex >= effectiveSlides.length ? 0 : activeIndex;
  const activeSlide = effectiveSlides[safeIndex];

  const pointerStartRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const addedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (activeIndex >= effectiveSlides.length) {
      setActiveIndex(0);
    }
  }, [activeIndex, effectiveSlides.length]);

  useEffect(() => {
    setSpotlightIndex(0);
  }, [safeIndex]);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (paused || prefersReduced || effectiveSlides.length <= 1) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % effectiveSlides.length);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [paused, effectiveSlides.length, safeIndex]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
      if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
    };
  }, []);

  const spotlightProducts = useMemo(
    () => pickSpotlightProducts(activeSlide, products),
    [activeSlide, products],
  );

  const activeProduct = spotlightProducts[spotlightIndex] ?? spotlightProducts[0] ?? null;

  const activeVariantOptions = useMemo(() => {
    if (!activeProduct) return [];
    return getProductVariantOptions(activeProduct);
  }, [activeProduct]);

  const selectedVariant = activeProduct
    ? selectedVariantByProduct[activeProduct.id] &&
      activeVariantOptions.some((opt) => opt.label === selectedVariantByProduct[activeProduct.id])
      ? selectedVariantByProduct[activeProduct.id]
      : activeVariantOptions[0]?.label ?? 'Standart'
    : 'Standart';

  const selectedOption = useMemo(() => {
    if (!activeProduct) return null;
    return getVariantOption(activeProduct, selectedVariant);
  }, [activeProduct, selectedVariant]);

  const resolvedPrice = selectedOption ? selectedOption.price : activeProduct?.price ?? 0;
  const resolvedStock = selectedOption ? selectedOption.stock : activeProduct?.stock ?? 0;
  const resolvedCompareAt = useMemo(() => {
    if (!activeProduct) return undefined;
    return getVariantCompareAtPrice(activeProduct, selectedVariant);
  }, [activeProduct, selectedVariant]);

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
    [cart],
  );

  const inCartQty = useMemo(() => {
    if (!activeProduct) return 0;
    return cart
      .filter((item) => item.productId === activeProduct.id && item.variant === selectedVariant)
      .reduce((sum, item) => sum + item.quantity, 0);
  }, [cart, activeProduct, selectedVariant]);

  const isRizesporSlide =
    activeSlide.targetCategory === 'Rizespor' || activeSlide.iconKey === 'flag';

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + effectiveSlides.length) % effectiveSlides.length);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % effectiveSlides.length);
  }

  function cycleSpotlight(delta: number) {
    if (spotlightProducts.length <= 1) return;
    setSpotlightIndex(
      (prev) => (prev + delta + spotlightProducts.length) % spotlightProducts.length,
    );
  }

  function suppressTrailingClick() {
    suppressNextClickRef.current = true;
    if (suppressTimerRef.current) window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 400);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    suppressNextClickRef.current = false;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (
      (e.target as HTMLElement).closest(
        'button, a, input, select, textarea, [data-no-banner-click="true"]',
      )
    ) {
      return;
    }
    pointerStartRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const start = pointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;
    pointerStartRef.current = null;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) >= SWIPE_THRESHOLD_PX) {
      suppressTrailingClick();
      if (dx < 0) goNext();
      else goPrev();
      return;
    }
    if (Math.hypot(dx, dy) >= 12) {
      suppressTrailingClick();
    }
  }

  function handlePointerCancel() {
    pointerStartRef.current = null;
  }

  function handleBannerClick(e: React.MouseEvent<HTMLDivElement>) {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (
      (e.target as HTMLElement).closest(
        'button, a, input, select, textarea, [data-no-banner-click="true"]',
      )
    ) {
      return;
    }
    onSlideAction(activeSlide);
  }

  function handleSpotlightCardClick(e: React.MouseEvent<HTMLDivElement>) {
    if (!activeProduct || !onOpenProduct) return;
    if (
      (e.target as HTMLElement).closest(
        'button, a, input, select, textarea, [data-no-product-click="true"]',
      )
    ) {
      return;
    }
    onOpenProduct(activeProduct);
  }

  function handleQuickAdd() {
    if (!activeProduct || !onAddToCart || resolvedStock <= 0) return;
    const productForCart =
      resolvedPrice !== activeProduct.price
        ? { ...activeProduct, price: resolvedPrice }
        : activeProduct;
    onAddToCart(productForCart, selectedVariant, 1);
    const key = `${activeProduct.id}:${selectedVariant}`;
    setJustAddedKey(key);
    if (addedTimerRef.current) window.clearTimeout(addedTimerRef.current);
    addedTimerRef.current = window.setTimeout(() => {
      setJustAddedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  }

  function handleInstantBuy() {
    if (!activeProduct || resolvedStock <= 0) return;
    const productForCart =
      resolvedPrice !== activeProduct.price
        ? { ...activeProduct, price: resolvedPrice }
        : activeProduct;
    if (onBuyNow) {
      onBuyNow(productForCart, selectedVariant, 1);
    } else if (onAddToCart) {
      onAddToCart(productForCart, selectedVariant, 1);
    }
  }

  const ActiveIcon = activeSlide.icon;
  const currentKey = activeProduct ? `${activeProduct.id}:${selectedVariant}` : '';
  const isJustAdded = Boolean(currentKey && justAddedKey === currentKey);

  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - cartSubtotal);
  const freeShippingWithThisProduct =
    remainingForFreeShipping > 0 && cartSubtotal + resolvedPrice >= freeShippingThreshold;
  const shippingProgressPct =
    freeShippingThreshold > 0
      ? Math.min(100, Math.round(((cartSubtotal + resolvedPrice) / freeShippingThreshold) * 100))
      : 100;

  return (
    <div
      className="relative w-full overflow-hidden rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] lg:bg-[#0B1015] shadow-[0_14px_36px_-22px_rgba(15,23,42,0.28)] lg:shadow-[0_22px_52px_-28px_rgba(15,23,42,0.42)] select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setPaused(false);
        }
      }}
      aria-roledescription="carousel"
      aria-label="Öne çıkan Rize ürünleri ve kampanyalar"
    >
      {/* ===================================================================== */}
      {/* MOBILE & TABLET LAYOUT (< lg): Clean photo stage + attached buy dock  */}
      {/* ===================================================================== */}
      <div className="lg:hidden flex flex-col">
        {/* Top Visual Photo Stage (unobstructed, touch-swipeable & fully tappable) */}
        <div
          className="group relative h-[215px] sm:h-[255px] w-full overflow-hidden bg-[#0B1015] touch-pan-y cursor-pointer active:opacity-[0.97] transition-opacity"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onClick={handleBannerClick}
        >
          {/* Background photography with GPU crossfade */}
          <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
            {effectiveSlides.map((slide, idx) => {
              const isCurrent = idx === safeIndex;
              const hasFailed = Boolean(failedImages[slide.id]);
              return (
                <div
                  key={slide.id}
                  className={`absolute inset-0 transition-opacity duration-500 ease-out ${
                    isCurrent ? 'opacity-100' : 'opacity-0'
                  }`}
                >
                  {!hasFailed && slide.imageUrl ? (
                    <img
                      src={slide.imageUrl}
                      alt=""
                      draggable={false}
                      referrerPolicy="no-referrer"
                      onError={() =>
                        setFailedImages((prev) => ({ ...prev, [slide.id]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[#13221B] via-[#0F172A] to-[#1E293B]" />
                  )}
                </div>
              );
            })}

            {/* Measured bottom-weighted contrast scrim so the top photo stays bright & vivid */}
            <div
              className={`absolute inset-0 ${
                isRizesporSlide
                  ? 'bg-gradient-to-t from-[#041812]/95 via-[#051B2C]/50 to-[#04101A]/30'
                  : 'bg-gradient-to-t from-[#0B1015]/94 via-[#0B1015]/42 to-[#0B1015]/28'
              }`}
            />
          </div>

          {/* Top Instagram-Story Progress Segments (generous tap hitbox, sleek 2.5px bar) */}
          <div
            data-no-banner-click="true"
            className="relative z-10 px-3 pt-2 flex items-center gap-1.5"
          >
            {effectiveSlides.map((slide, idx) => {
              const isCurrent = idx === safeIndex;
              return (
                <button
                  key={slide.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex(idx);
                  }}
                  aria-label={`${idx + 1}. kampanya: ${slide.title}`}
                  aria-current={isCurrent ? 'true' : undefined}
                  className="flex-1 py-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB923C] rounded"
                >
                  <span className="relative block h-[3px] w-full rounded-full bg-white/30 overflow-hidden">
                    {isCurrent && (
                      <span
                        key={`m-${safeIndex}-${paused ? 'p' : 'r'}`}
                        className={`absolute inset-0 rounded-full origin-left ${
                          isRizesporSlide ? 'bg-[#4ADE80]' : 'bg-[#FFFFFF]'
                        } ${paused ? 'scale-x-100' : 'hero-progress-bar'}`}
                        style={
                          !paused
                            ? ({
                                '--hero-slide-duration': `${AUTO_ADVANCE_MS}ms`,
                              } as React.CSSProperties)
                            : undefined
                        }
                      />
                    )}
                    {idx < safeIndex && (
                      <span className="absolute inset-0 rounded-full bg-white/80" />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Bottom Photo Copy + Clean Inline Campaign Link & Arrows */}
          <div className="absolute inset-x-0 bottom-0 z-10 px-4 pb-3.5 pt-8 flex flex-col justify-end">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#FED7AA] mb-1">
              <ActiveIcon
                className={`w-3.5 h-3.5 shrink-0 ${
                  isRizesporSlide ? 'text-[#6EE7B7]' : 'text-[#FB923C]'
                }`}
              />
              <span className="truncate">{activeSlide.kicker}</span>
            </div>

            <h1 className="font-display text-[20px] sm:text-[24px] font-semibold leading-[1.15] tracking-[-0.015em] text-[#FFFFFF] line-clamp-2">
              {activeSlide.title}
            </h1>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSlideAction(activeSlide);
                }}
                className="inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-semibold text-white group-hover:text-[#FDBA74] hover:text-[#FDBA74] transition-colors cursor-pointer min-h-[32px] whitespace-nowrap"
              >
                <span>{activeSlide.ctaLabel}</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 text-[#FB923C]" />
              </button>

              {effectiveSlides.length > 1 && (
                <div
                  data-no-banner-click="true"
                  className="flex items-center gap-1 shrink-0"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goPrev();
                    }}
                    aria-label="Önceki kampanya"
                    className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/20 text-white flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      goNext();
                    }}
                    aria-label="Sonraki kampanya"
                    className="w-8 h-8 rounded-full bg-black/35 backdrop-blur-md border border-white/20 text-white flex items-center justify-center active:scale-95 transition-transform cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Attached Native-App Direct-Sales Product Dock (high contrast in light & dark mode) */}
        {activeProduct && (
          <div className="bg-[#FFFFFF] border-t border-[#E2E8F0] p-3.5 sm:p-4 space-y-3">
            {/* Compact Product Row (entire row opens product detail) */}
            <div
              onClick={handleSpotlightCardClick}
              className="flex items-center gap-3 cursor-pointer rounded-xl -m-1 p-1 active:bg-[#F8FAFC] transition-colors"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenProduct?.(activeProduct);
                }}
                className="w-[72px] h-[72px] sm:w-20 sm:h-20 rounded-xl overflow-hidden shrink-0 border border-[#E2E8F0] bg-[#F1F5F9] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
                aria-label={`${activeProduct.title} ürün detayını aç`}
              >
                <ProductVisual
                  imageUrl={activeProduct.imageUrl}
                  svgVariant={activeProduct.svgVariant}
                  title={activeProduct.title}
                  category={activeProduct.category}
                  size="card"
                  priority
                  className="w-full h-full"
                />
              </button>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#64748B] truncate">
                    {activeProduct.badge
                      ? `${activeProduct.category} · ${activeProduct.badge}`
                      : activeProduct.category}
                  </span>

                  {spotlightProducts.length > 1 && (
                    <div
                      data-no-product-click="true"
                      className="flex items-center gap-1 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          cycleSpotlight(-1);
                        }}
                        aria-label="Önceki önerilen ürün"
                        className="w-7 h-7 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] flex items-center justify-center active:scale-95 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-[11px] font-semibold text-[#64748B] tabular-nums px-0.5">
                        {spotlightIndex + 1}/{spotlightProducts.length}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          cycleSpotlight(1);
                        }}
                        aria-label="Sonraki önerilen ürün"
                        className="w-7 h-7 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] flex items-center justify-center active:scale-95 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenProduct?.(activeProduct);
                  }}
                  className="block w-full text-left text-sm sm:text-[15px] font-semibold text-[#0F172A] hover:text-[#EA580C] transition-colors truncate cursor-pointer"
                >
                  {activeProduct.title}
                </button>

                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[17px] sm:text-lg font-bold text-[#0F172A] tabular-nums tracking-tight">
                      {formatTRY(resolvedPrice)}
                    </span>
                    {resolvedCompareAt && resolvedCompareAt > resolvedPrice && (
                      <span className="text-xs text-[#94A3B8] line-through tabular-nums">
                        {formatTRY(resolvedCompareAt)}
                      </span>
                    )}
                  </div>

                  {resolvedStock > 0 ? (
                    <LiveViewersIndicator
                      product={activeProduct}
                      variant="row"
                      tone="default"
                      priority
                      className="text-[11px] whitespace-nowrap shrink-0"
                    />
                  ) : (
                    <span className="text-[11px] font-medium text-[#DC2626] whitespace-nowrap shrink-0">
                      Tükendi
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Single-line Horizontal Variant Strip with live per-variant prices */}
            {activeVariantOptions.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {activeVariantOptions.slice(0, 4).map((opt) => {
                  const isSelected = opt.label === selectedVariant;
                  const optOut = opt.stock <= 0;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setSelectedVariantByProduct((prev) => ({
                          ...prev,
                          [activeProduct.id]: opt.label,
                        }))
                      }
                      aria-pressed={isSelected}
                      className={`h-8 px-2.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer border inline-flex items-center gap-1.5 ${
                        optOut ? 'opacity-55' : ''
                      } ${
                        isSelected
                          ? 'bg-[#FFF7ED] text-[#C2410C] border-[#EA580C]'
                          : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:border-[#CBD5E1]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      <span
                        className={`font-mono text-[10px] tabular-nums ${
                          isSelected ? 'text-[#EA580C] font-semibold' : 'text-[#64748B]'
                        }`}
                      >
                        {formatTRY(opt.price)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Side-by-Side 44px Thumb-Zone Conversion Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={resolvedStock <= 0}
                onClick={handleQuickAdd}
                className={`h-11 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-all cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed ${
                  isJustAdded
                    ? 'bg-[#16A34A] text-white border border-[#16A34A]'
                    : 'btn-primary'
                }`}
              >
                {isJustAdded ? (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>Eklendi</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4 shrink-0" />
                    <span className="tabular-nums">
                      {inCartQty > 0 ? `Sepette (${inCartQty})` : 'Sepete Ekle'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={resolvedStock <= 0}
                onClick={handleInstantBuy}
                className="btn-secondary h-11 inline-flex items-center justify-center gap-1.5 px-3 text-[13px] font-semibold whitespace-nowrap cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Zap className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                <span>Hemen Al</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* DESKTOP LAYOUT (lg+): Full-bleed cinematic split stage                */}
      {/* ===================================================================== */}
      <div
        className="hidden lg:flex group relative min-h-[415px] flex-col justify-between touch-pan-y cursor-pointer"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleBannerClick}
      >
        {/* Background photography layer with GPU crossfade & subtle ambient scale */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
          {effectiveSlides.map((slide, idx) => {
            const isCurrent = idx === safeIndex;
            const hasFailed = Boolean(failedImages[slide.id]);
            return (
              <div
                key={slide.id}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                  isCurrent ? 'opacity-100' : 'opacity-0'
                }`}
              >
                {!hasFailed && slide.imageUrl ? (
                  <img
                    src={slide.imageUrl}
                    alt=""
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [slide.id]: true }))
                    }
                    className={`w-full h-full object-cover transition-transform duration-[6800ms] ease-out ${
                      isCurrent && !paused ? 'scale-[1.045]' : 'scale-100'
                    }`}
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#13221B] via-[#0F172A] to-[#1E293B]" />
                )}
              </div>
            );
          })}

          {/* Multi-stop measured contrast scrim */}
          <div
            className={`absolute inset-0 transition-colors duration-500 ${
              isRizesporSlide
                ? 'bg-gradient-to-r from-[#041812]/94 via-[#051B2C]/78 to-[#061524]/68'
                : 'bg-gradient-to-r from-[#0B1015]/94 via-[#0B1015]/74 to-[#0B1015]/52'
            }`}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#080C10]/85 via-transparent to-[#080C10]/25" />
        </div>

        {/* Two-column shoppable hero content */}
        <div className="relative z-10 flex-1 grid grid-cols-12 items-center gap-8 px-11 py-8">
          {/* Left column: Campaign Story & Primary CTA */}
          <div className="col-span-7 flex flex-col justify-center space-y-4">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[#FED7AA] tracking-wide">
              <ActiveIcon
                className={`w-4 h-4 shrink-0 ${
                  isRizesporSlide ? 'text-[#6EE7B7]' : 'text-[#FB923C]'
                }`}
              />
              <span>{activeSlide.kicker}</span>
            </div>

            <h1 className="font-display text-[clamp(2rem,3vw,2.65rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#FFFFFF] max-w-xl">
              {activeSlide.title}
            </h1>

            <p className="text-[15px] text-white/80 leading-relaxed max-w-lg line-clamp-3">
              {activeSlide.subtitle}
            </p>

            {/* Action row */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSlideAction(activeSlide);
                }}
                className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-[0.985] ${
                  isRizesporSlide
                    ? 'rounded-xl bg-gradient-to-r from-[#007E43] via-[#006652] to-[#004B9B] text-white border border-white/25 shadow-[0_8px_22px_-6px_rgba(0,75,155,0.55)] hover:brightness-110'
                    : 'btn-primary'
                }`}
              >
                <span>{activeSlide.ctaLabel}</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>

              {onOpenAdvisor && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAdvisor();
                  }}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-white bg-white/10 hover:bg-white/18 border border-white/20 backdrop-blur-md whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#FDBA74] shrink-0" />
                  <span>Ne Alsam?</span>
                </button>
              )}
            </div>

            {/* Quiet unboxed trust proof strip */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1 text-xs text-white/65">
              <span>Soğuk Zincir Paketleme</span>
              <span aria-hidden="true">·</span>
              <span>Kapıda Ödeme & Kart</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {formatTRY(freeShippingThreshold)} Üzeri Ücretsiz Kargo
              </span>
            </div>
          </div>

          {/* Right column: Direct-to-Cart Shoppable Product Spotlight */}
          {activeProduct && (
            <div data-no-banner-click="true" className="col-span-5 w-full cursor-default">
              <div
                className={`rounded-xl bg-[#0F151C]/84 backdrop-blur-xl border p-5 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.65)] transition-colors ${
                  isRizesporSlide ? 'border-[#34D399]/35' : 'border-white/15'
                }`}
              >
                {/* Card Header + Quick-Pick Product Switcher */}
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
                  <div className="min-w-0 flex items-center gap-2 text-xs text-white/75">
                    <span className="font-semibold text-white">Doğrudan Sipariş</span>
                    <span aria-hidden="true" className="text-white/35">
                      ·
                    </span>
                    <span className="truncate">{activeProduct.category}</span>
                  </div>

                  {spotlightProducts.length > 1 && (
                    <div
                      className="flex items-center gap-1 shrink-0"
                      role="tablist"
                      aria-label="Bu kampanyadaki öne çıkan ürünler"
                    >
                      {spotlightProducts.map((item, idx) => {
                        const isPicked = idx === spotlightIndex;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={isPicked}
                            aria-label={`${item.title} ürününü göster`}
                            onClick={() => setSpotlightIndex(idx)}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                              isPicked
                                ? 'keep-light bg-white text-[#0F172A]'
                                : 'bg-white/10 text-white/75 hover:bg-white/20 hover:text-white'
                            }`}
                          >
                            0{idx + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Product Core Row (entire row opens product detail) */}
                <div
                  onClick={handleSpotlightCardClick}
                  className="flex items-start gap-3.5 pt-3.5 cursor-pointer rounded-lg -mx-1.5 px-1.5 pb-1 hover:bg-white/[0.04] transition-colors"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenProduct?.(activeProduct);
                    }}
                    className="w-24 h-24 rounded-lg overflow-hidden shrink-0 border border-white/15 bg-[#1C242C] cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB923C]"
                    aria-label={`${activeProduct.title} detayını aç`}
                  >
                    <ProductVisual
                      imageUrl={activeProduct.imageUrl}
                      svgVariant={activeProduct.svgVariant}
                      title={activeProduct.title}
                      category={activeProduct.category}
                      size="card"
                      priority
                      className="w-full h-full"
                    />
                  </button>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenProduct?.(activeProduct);
                      }}
                      className="text-left text-[15px] font-semibold text-white hover:text-[#FDBA74] transition-colors leading-snug line-clamp-2 cursor-pointer"
                    >
                      {activeProduct.title}
                    </button>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/65">
                      {activeProduct.badge && (
                        <>
                          <span className="text-[#FDBA74] font-medium">
                            {activeProduct.badge}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {resolvedStock > 0 ? (
                        <LiveViewersIndicator
                          product={activeProduct}
                          variant="row"
                          tone="dark"
                          priority
                        />
                      ) : (
                        <span className="text-[#FCA5A5] font-medium">Tükendi</span>
                      )}
                    </div>

                    <div className="flex items-baseline gap-2 pt-0.5">
                      <span className="text-xl font-bold text-white tabular-nums tracking-tight">
                        {formatTRY(resolvedPrice)}
                      </span>
                      {resolvedCompareAt && resolvedCompareAt > resolvedPrice && (
                        <span className="text-xs text-white/45 line-through tabular-nums">
                          {formatTRY(resolvedCompareAt)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Variant Selector with Live Per-Variant Prices */}
                {activeVariantOptions.length > 1 && (
                  <div className="pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeVariantOptions.slice(0, 4).map((opt) => {
                        const isSelected = opt.label === selectedVariant;
                        const optOut = opt.stock <= 0;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            onClick={() =>
                              setSelectedVariantByProduct((prev) => ({
                                ...prev,
                                [activeProduct.id]: opt.label,
                              }))
                            }
                            aria-pressed={isSelected}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer border inline-flex items-center gap-1.5 ${
                              optOut ? 'opacity-55' : ''
                            } ${
                              isSelected
                                ? 'bg-white/18 text-white border-[#FB923C]'
                                : 'bg-white/5 text-white/75 border-white/15 hover:bg-white/12 hover:text-white'
                            }`}
                          >
                            <span>{opt.label}</span>
                            <span
                              className={`font-mono text-[10px] tabular-nums ${
                                isSelected ? 'text-[#FDBA74] font-semibold' : 'text-white/55'
                              }`}
                            >
                              {formatTRY(opt.price)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Live Free-Shipping Progress Bar */}
                <div className="pt-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-white/70 mb-1.5">
                    {remainingForFreeShipping === 0 ? (
                      <span className="text-[#86EFAC] font-medium">
                        Sepetiniz ücretsiz kargo sınırını geçti
                      </span>
                    ) : freeShippingWithThisProduct ? (
                      <span className="text-[#FDBA74] font-medium">
                        Bu ürünle siparişiniz ücretsiz kargo olur
                      </span>
                    ) : (
                      <span className="tabular-nums">
                        Ücretsiz kargoya{' '}
                        <strong className="text-white font-semibold">
                          {formatTRY(
                            Math.max(0, freeShippingThreshold - (cartSubtotal + resolvedPrice)),
                          )}
                        </strong>{' '}
                        kalır
                      </span>
                    )}
                    <span className="tabular-nums text-white/50">{shippingProgressPct}%</span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/12 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-transform duration-300 origin-left ${
                        remainingForFreeShipping === 0 || freeShippingWithThisProduct
                          ? 'bg-[#4ADE80]'
                          : 'bg-[#FB923C]'
                      }`}
                      style={{ transform: `scaleX(${shippingProgressPct / 100})` }}
                    />
                  </div>
                </div>

                {/* Direct Sales Actions */}
                <div className="grid grid-cols-2 gap-2 pt-3.5">
                  <button
                    type="button"
                    disabled={resolvedStock <= 0}
                    onClick={handleQuickAdd}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-all cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed ${
                      isJustAdded
                        ? 'bg-[#16A34A] text-white border border-[#22C55E]'
                        : 'btn-primary'
                    }`}
                  >
                    {isJustAdded ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        <span>Sepete Eklendi</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-4 h-4 shrink-0" />
                        <span className="tabular-nums">
                          {inCartQty > 0 ? `Sepette (${inCartQty}) · +1` : 'Sepete Ekle'}
                        </span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={resolvedStock <= 0}
                    onClick={handleInstantBuy}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl text-[13px] font-semibold whitespace-nowrap text-white bg-white/12 hover:bg-white/20 border border-white/20 transition-colors cursor-pointer active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Zap className="w-3.5 h-3.5 text-[#FDBA74] shrink-0" />
                    <span>Hemen Al</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Desktop Interactive Chapter Rail */}
        <div
          data-no-banner-click="true"
          className="relative z-10 border-t border-white/10 bg-[#080C10]/78 backdrop-blur-md px-11 py-2.5 cursor-default"
        >
          <div className="flex items-center justify-between gap-3">
            <div
              className="flex-1 grid gap-2.5"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, effectiveSlides.length)}, minmax(0, 1fr))`,
              }}
            >
              {effectiveSlides.map((slide, idx) => {
                const isCurrent = idx === safeIndex;
                const label = getShortChapterLabel(slide);
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`${idx + 1}. kampanya: ${slide.title}`}
                    aria-current={isCurrent ? 'true' : undefined}
                    className="group relative flex flex-col gap-1.5 py-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FB923C] rounded-md"
                  >
                    <span className="relative block h-[2.5px] w-full rounded-full bg-white/18 overflow-hidden">
                      {isCurrent && (
                        <span
                          key={`d-${safeIndex}-${paused ? 'p' : 'r'}`}
                          className={`absolute inset-0 rounded-full origin-left ${
                            isRizesporSlide ? 'bg-[#4ADE80]' : 'bg-[#FB923C]'
                          } ${paused ? 'scale-x-100' : 'hero-progress-bar'}`}
                          style={
                            !paused
                              ? ({
                                  '--hero-slide-duration': `${AUTO_ADVANCE_MS}ms`,
                                } as React.CSSProperties)
                              : undefined
                          }
                        />
                      )}
                      {idx < safeIndex && (
                        <span className="absolute inset-0 rounded-full bg-white/55" />
                      )}
                    </span>

                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[11px] font-semibold tabular-nums shrink-0 transition-colors ${
                          isCurrent
                            ? 'text-white'
                            : 'text-white/45 group-hover:text-white/80'
                        }`}
                      >
                        0{idx + 1}
                      </span>
                      <span
                        className={`text-xs truncate transition-colors ${
                          isCurrent
                            ? 'text-white font-medium'
                            : 'text-white/55 group-hover:text-white/85'
                        }`}
                      >
                        {label}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {effectiveSlides.length > 1 && (
              <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-white/10">
                <button
                  type="button"
                  onClick={goPrev}
                  aria-label="Önceki kampanya"
                  className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/18 border border-white/12 text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Sonraki kampanya"
                  className="w-8 h-8 rounded-lg bg-white/8 hover:bg-white/18 border border-white/12 text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
