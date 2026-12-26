import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  HandHeart,
  LogIn,
  Menu,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
  User,
  X,
} from 'lucide-react';
import type { ActiveView, CategoryRecord, Product, ProductCategory } from '../types';
import { getCategoryIcon } from '../lib/categoryIcons';
import { formatTRY } from '../lib/firebase';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { ThemeSegmentedControl, ThemeToggle } from './ThemeToggle';
import { BrandLogo } from './BrandLogo';
import { isWomenCraftProduct } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import { getProductPriceRange } from '../lib/productVariants';

function getMenuThumbUrl(url?: string): string {
  if (!url) return '';
  if (url.startsWith('/src/assets/images/') && !url.startsWith('/src/assets/images/thumbs/')) {
    const filename = url.slice('/src/assets/images/'.length);
    if (filename && !filename.includes('/')) {
      return `/src/assets/images/thumbs/${filename}`;
    }
  }
  return url;
}

function MenuThumbnail({
  imageUrl,
  alt,
  size,
  fallbackIcon,
  className = '',
  imgClassName = '',
}: {
  imageUrl?: string;
  alt: string;
  size: number;
  fallbackIcon?: string;
  className?: string;
  imgClassName?: string;
}) {
  const thumbUrl = getMenuThumbUrl(imageUrl);
  const [src, setSrc] = useState(thumbUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(getMenuThumbUrl(imageUrl));
    setFailed(false);
  }, [imageUrl]);

  const FallbackIcon = getCategoryIcon(fallbackIcon);

  if (!src || failed) {
    return (
      <span className={`flex items-center justify-center ${className}`}>
        <FallbackIcon className="w-5 h-5 text-[#EA580C]" />
      </span>
    );
  }

  return (
    <span className={`block overflow-hidden ${className}`}>
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        decoding="async"
        loading="eager"
        referrerPolicy="no-referrer"
        onError={() => {
          if (imageUrl && src !== imageUrl) {
            setSrc(imageUrl);
          } else {
            setFailed(true);
          }
        }}
        className={`w-full h-full object-cover ${imgClassName}`}
      />
    </span>
  );
}

interface HeaderProps {
  activeView: ActiveView;
  isRizesporTheme?: boolean;
  onNavigate: (view: ActiveView) => void;
  categories: CategoryRecord[];
  selectedCategory: 'Tümü' | ProductCategory;
  onSelectCategory: (category: 'Tümü' | ProductCategory) => void;
  categoryCounts: Record<'Tümü' | ProductCategory, number>;
  products?: Product[];
  onSelectProduct?: (product: Product) => void;
  cartCount: number;
  onOpenCart: () => void;
  searchQuery?: string;
  onSearch?: (query: string) => void;
  isLoggedIn?: boolean;
  onOpenAuth?: () => void;
}

const NAV_ITEMS: {
  id: ActiveView;
  label: string;
  icon: typeof Store;
  iconBadgeClass: string;
}[] = [
  {
    id: 'catalog',
    label: 'Ürünler',
    icon: Store,
    iconBadgeClass:
      'bg-[#FFEDD5] text-[#EA580C]',
  },
  {
    id: 'women-project',
    label: 'Kadın Emeği',
    icon: HandHeart,
    iconBadgeClass:
      'bg-[#FFE4E6] text-[#BE123C]',
  },
  {
    id: 'account',
    label: 'Hesabım',
    icon: User,
    iconBadgeClass:
      'bg-[#D1FAE5] text-[#059669]',
  },
  {
    id: 'orders',
    label: 'Siparişler',
    icon: Package,
    iconBadgeClass:
      'bg-[#FEF3C7] text-[#D97706]',
  },
];

export function Header({
  activeView,
  isRizesporTheme = false,
  onNavigate,
  categories,
  selectedCategory,
  onSelectCategory,
  categoryCounts,
  products = [],
  onSelectProduct,
  cartCount,
  onOpenCart,
  searchQuery = '',
  onSearch,
  isLoggedIn = false,
  onOpenAuth,
}: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileCatsOpen, setMobileCatsOpen] = useState(false);
  const [catalogMenuOpen, setCatalogMenuOpen] = useState(false);
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [localSearch, setLocalSearch] = useState(searchQuery);

  const navRef = useRef<HTMLElement | null>(null);
  const catalogWrapRef = useRef<HTMLDivElement | null>(null);
  const searchWrapRef = useRef<HTMLFormElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const btnRefs = useRef<Partial<Record<ActiveView, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
    visible: boolean;
  }>({
    left: 0,
    top: 6,
    width: 0,
    height: 36,
    visible: false,
  });

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => item.id !== 'account' || isLoggedIn),
    [isLoggedIn],
  );

  const categoryPreviewMap = useMemo(() => {
    const map: Record<string, Product> = {};
    for (const product of products) {
      if (!product.active) continue;
      const existing = map[product.category];
      if (!existing) {
        map[product.category] = product;
        continue;
      }
      const existingHasImg = Boolean(existing.imageUrl);
      const nextHasImg = Boolean(product.imageUrl);
      if (!existingHasImg && nextHasImg) {
        map[product.category] = product;
      } else if (existingHasImg === nextHasImg && !existing.featured && product.featured) {
        map[product.category] = product;
      }
    }
    return map;
  }, [products]);

  const spotlightProducts = useMemo(() => {
    const active = products.filter((p) => p.active);
    const pool = hoveredCategory
      ? active.filter((p) => p.category === hoveredCategory)
      : active;
    const sorted = [...pool].sort((a, b) => {
      if (a.featured !== b.featured) return a.featured ? -1 : 1;
      if (Boolean(a.badge) !== Boolean(b.badge)) return a.badge ? -1 : 1;
      return b.stock - a.stock;
    });
    return sorted.slice(0, 3);
  }, [products, hoveredCategory]);

  // Pre-warm tiny ~3 KB 112x112 menu thumbnails in background so dropdown opens instantaneously
  useEffect(() => {
    const urls = new Set<string>();
    for (const product of Object.values(categoryPreviewMap)) {
      const thumb = getMenuThumbUrl(product.imageUrl);
      if (thumb) urls.add(thumb);
    }
    for (const product of spotlightProducts) {
      const thumb = getMenuThumbUrl(product.imageUrl);
      if (thumb) urls.add(thumb);
    }
    if (urls.size === 0) return;

    const timer = window.setTimeout(() => {
      urls.forEach((url) => {
        const img = new Image();
        img.decoding = 'async';
        img.src = url;
      });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [categoryPreviewMap, spotlightProducts]);

  useEffect(() => {
    setLocalSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!catalogMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (catalogWrapRef.current && !catalogWrapRef.current.contains(e.target as Node)) {
        setCatalogMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCatalogMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [catalogMenuOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const focusTimer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 80);
    const onPointerDown = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [searchOpen]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  function openCatalogMenu() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setCatalogMenuOpen(true);
  }

  function scheduleCloseCatalogMenu() {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      setCatalogMenuOpen(false);
      setHoveredCategory(null);
      closeTimerRef.current = null;
    }, 160);
  }

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const targetId: ActiveView = activeView === 'product' ? 'catalog' : activeView;
      const activeBtn = btnRefs.current[targetId];
      const navEl = navRef.current;
      if (!activeBtn || !navEl) {
        setIndicator((prev) => ({ ...prev, visible: false }));
        return;
      }
      const navRect = navEl.getBoundingClientRect();
      const btnRect = activeBtn.getBoundingClientRect();
      setIndicator({
        left: btnRect.left - navRect.left,
        top: btnRect.top - navRect.top,
        width: btnRect.width,
        height: btnRect.height,
        visible: true,
      });
    };

    updateIndicator();

    const ro =
      typeof ResizeObserver !== 'undefined' && navRef.current
        ? new ResizeObserver(updateIndicator)
        : null;
    if (ro && navRef.current) ro.observe(navRef.current);
    window.addEventListener('resize', updateIndicator);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateIndicator);
    };
  }, [activeView, searchOpen, categoryCounts, isLoggedIn]);

  function handleNavClick(view: ActiveView) {
    setMobileOpen(false);
    setMobileCatsOpen(false);
    setCatalogMenuOpen(false);
    if (view === 'catalog') {
      onSelectCategory('Tümü');
      return;
    }
    onNavigate(view);
  }

  function handleCategoryPick(category: 'Tümü' | ProductCategory) {
    setMobileOpen(false);
    setMobileCatsOpen(false);
    setCatalogMenuOpen(false);
    onSelectCategory(category);
  }

  function handleOpenSearch() {
    setCatalogMenuOpen(false);
    setSearchOpen(true);
  }

  function handleCloseSearch() {
    setSearchOpen(false);
  }

  function handleSearchFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!searchOpen) {
      handleOpenSearch();
      return;
    }
    const trimmed = localSearch.trim();
    if (!trimmed && !searchQuery.trim()) {
      searchInputRef.current?.focus();
      return;
    }
    onSearch?.(trimmed);
  }

  return (
    <header
      className={`sticky top-0 z-40 transition-all duration-200 ${
        isRizesporTheme
          ? scrolled
            ? 'bg-[#EEF5F2]/90 backdrop-blur-xl border-b border-[#00703C]/25 shadow-[0_4px_20px_-8px_rgba(0,75,155,0.18)]'
            : 'bg-[#EEF5F2]/95 backdrop-blur-lg border-b border-[#00703C]/20'
          : scrolled
            ? 'bg-[#FEFCFA]/90 backdrop-blur-xl border-b border-[#FED7AA]/75 lg:border-[#E2E8F0] lg:shadow-[0_4px_20px_-8px_rgba(15,23,42,0.08)]'
            : 'bg-[#FEFCFA]/95 backdrop-blur-lg border-b border-[#FED7AA]/65 lg:border-[#E2E8F0]/80 lg:'
      }`}
    >
      <div
        className={`max-w-[1280px] mx-auto px-3 sm:px-5 md:px-10 h-[60px] sm:h-[68px] flex items-center justify-between gap-2 sm:gap-4 md:gap-8 ${
          isRizesporTheme
            ? 'text-[#0F172A]'
            : 'text-[#0F172A]'
        }`}
      >
        {/* Zone 1: Custom Rizeden.net emblem + wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('store')}
          aria-label="Rizeden.net Ana Sayfa"
          className={`group inline-flex items-center whitespace-nowrap shrink-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
            isRizesporTheme
              ? 'focus-visible:ring-[#00703C]'
              : 'focus-visible:ring-[#EA580C]'
          }`}
        >
          <BrandLogo size="md" />
        </button>

        {/* Zone 2: Floating pill dock with GPU-sliding active pill */}
        <nav
          ref={navRef}
          aria-label="Ana gezinme"
          className={`hidden lg:flex relative items-center gap-1 p-1.5 rounded-full border transition-colors duration-200 ${
            isRizesporTheme
              ? 'bg-gradient-to-r from-[#ECFDF5] via-[#E6F4F1] to-[#EFF6FF] border-[#00703C]/30 shadow-[inset_0_1px_2px_rgba(0,112,60,0.08),0_4px_14px_-6px_rgba(0,75,155,0.22)]'
              : 'bg-gradient-to-r from-[#FFF7ED] via-[#FFEDD5]/80 to-[#FEF3C7]/70 border-[#FED7AA] shadow-[inset_0_1px_2px_rgba(234,88,12,0.08),0_4px_14px_-6px_rgba(234,88,12,0.22)]'
          }`}
        >
          {/* Sliding active capsule */}
          <span
            aria-hidden="true"
            className={`absolute top-0 left-0 rounded-full border pointer-events-none transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              activeView === 'women-project'
                ? 'bg-gradient-to-b from-[#E11D48] to-[#BE123C] border-[#BE123C] shadow-[0_6px_18px_-3px_rgba(190,18,60,0.52),inset_0_1px_0_rgba(255,255,255,0.28)]'
                : isRizesporTheme
                  ? 'bg-gradient-to-r from-[#00703C] via-[#005E54] to-[#004B9B] border-[#005A34] shadow-[0_6px_18px_-3px_rgba(0,75,155,0.48),inset_0_1px_0_rgba(255,255,255,0.28)]'
                  : 'bg-gradient-to-b from-[#F97316] to-[#EA580C] border-[#EA580C] shadow-[0_6px_18px_-3px_rgba(234,88,12,0.55),inset_0_1px_0_rgba(255,255,255,0.32)]'
            } ${indicator.visible ? 'opacity-100' : 'opacity-0'}`}
            style={{
              width: indicator.width,
              height: indicator.height,
              transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
            }}
          />

          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive =
              activeView === item.id || (activeView === 'product' && item.id === 'catalog');

            if (item.id === 'catalog') {
              return (
                <div
                  key={item.id}
                  ref={catalogWrapRef}
                  className="relative"
                  onMouseEnter={openCatalogMenu}
                  onMouseLeave={scheduleCloseCatalogMenu}
                >
                  <button
                    ref={(el) => {
                      btnRefs.current[item.id] = el;
                    }}
                    type="button"
                    onClick={() => handleNavClick('catalog')}
                    onFocus={openCatalogMenu}
                    aria-current={isActive ? 'page' : undefined}
                    aria-haspopup="menu"
                    aria-expanded={catalogMenuOpen}
                    className={`group/catalog relative z-10 inline-flex items-center gap-2.5 pl-2.5 py-2 rounded-full whitespace-nowrap shrink-0 cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                      searchOpen ? 'pr-3 lg:pr-4' : 'pr-4'
                    } ${
                      isActive
                        ? 'text-white'
                        : 'bg-gradient-to-b from-[#FFFFFF] via-[#FFFBF5] to-[#FFEDD5] text-[#9A3412] border border-[#FDBA74] shadow-[0_3px_12px_-3px_rgba(234,88,12,0.32),inset_0_1px_0_rgba(255,255,255,0.92)] hover:border-[#F97316] hover:text-[#EA580C] hover:shadow-[0_6px_18px_-4px_rgba(234,88,12,0.42)] hover:-translate-y-[0.5px]'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-full inline-flex items-center justify-center transition-all duration-200 group-hover/catalog:scale-105 ${
                        isActive
                          ? 'bg-white/22 text-white ring-1 ring-white/30'
                          : 'bg-gradient-to-br from-[#FB923C] via-[#F97316] to-[#EA580C] text-white shadow-[0_3px_10px_-2px_rgba(234,88,12,0.55),inset_0_1px_0_rgba(255,255,255,0.35)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 stroke-[2.2]" />
                    </span>
                    <span
                      className={`text-[15px] font-bold tracking-[-0.015em] leading-none ${
                        searchOpen ? 'hidden lg:inline' : ''
                      }`}
                    >
                      {item.label}
                    </span>
                    {categoryCounts['Tümü'] > 0 && (
                      <span
                        className={`hidden sm:inline-flex items-center justify-center px-1.5 h-5 rounded-full text-[11px] font-bold tabular-nums transition-colors duration-200 ${
                          searchOpen ? 'lg:inline-flex sm:hidden' : ''
                        } ${
                          isActive
                            ? 'bg-white/22 text-white'
                            : 'bg-[#EA580C]/12 text-[#C2410C]'
                        }`}
                      >
                        {categoryCounts['Tümü']}
                      </span>
                    )}
                    <ChevronDown
                      className={`w-4 h-4 stroke-[2.2] transition-transform duration-200 ${
                        isActive
                          ? 'text-white/95'
                          : catalogMenuOpen
                            ? 'text-[#EA580C]'
                            : 'text-[#C2410C]/80'
                      } ${catalogMenuOpen ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {catalogMenuOpen && (
                    <div className="absolute md:-left-36 lg:-left-20 top-full pt-3 z-50 w-[min(780px,calc(100vw-32px))] md:w-[680px] lg:w-[780px] [contain:layout_style]">
                      <div
                        role="menu"
                        aria-label="Ürün kategorileri"
                        onMouseLeave={() => setHoveredCategory(null)}
                        className="rounded-3xl border border-[#FED7AA]/90 bg-[#FFFFFF] overflow-hidden shadow-[0_24px_52px_-16px_rgba(15,23,42,0.24),0_8px_20px_-10px_rgba(234,88,12,0.18)]"
                      >
                        {/* Warm inviting storefront banner header */}
                        <div className="flex items-center justify-between gap-4 px-5 py-4 bg-gradient-to-r from-[#FFF7ED] via-[#FFEDD5]/75 to-[#FEF3C7]/55 border-b border-[#FED7AA]/70">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#FB923C] to-[#EA580C] text-white flex items-center justify-center shrink-0 shadow-[0_6px_14px_-4px_rgba(234,88,12,0.5)]">
                              <Sparkles className="w-5 h-5" />
                            </span>
                            <div className="min-w-0">
                              <p className="font-display text-[15px] font-bold text-[#0F172A] tracking-tight">
                                Rize Yaylalarından Yöresel Lezzetler
                              </p>
                              <p className="text-xs text-[#7C2D12]/80 truncate">
                                Yeni hasat doğal bal, ilk hasat çay, yayla peyniri ve taptaze yöresel seçkiler
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleCategoryPick('Tümü')}
                            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-gradient-to-b from-[#F97316] to-[#EA580C] text-white shadow-[0_6px_16px_-4px_rgba(234,88,12,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] hover:brightness-105 hover:-translate-y-0.5 active:translate-y-0 transition-all cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <span>Tümünü Keşfet ({categoryCounts['Tümü']})</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Main Showcase Body: Categories + Live Product Spotlight */}
                        <div className="grid grid-cols-1 lg:grid-cols-[1fr_248px]">
                          {/* Left: Visual Category Cards with 112x112 lightweight thumbnails */}
                          <div className="p-3.5 grid grid-cols-2 gap-2">
                            {categories.map((cat) => {
                              const previewProduct = categoryPreviewMap[cat.name];
                              const isSelected =
                                activeView === 'catalog' && selectedCategory === cat.name;
                              const isHovered = hoveredCategory === cat.name;
                              const isRizesporCat = cat.name === 'Rizespor';
                              const count = categoryCounts[cat.name] ?? 0;

                              return (
                                <button
                                  key={cat.id}
                                  type="button"
                                  role="menuitem"
                                  onMouseEnter={() => setHoveredCategory(cat.name)}
                                  onFocus={() => setHoveredCategory(cat.name)}
                                  onClick={() => handleCategoryPick(cat.name)}
                                  className={`group/cat flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors duration-150 cursor-pointer border ${
                                    isSelected || isHovered
                                      ? isRizesporCat
                                        ? 'bg-gradient-to-r from-[#ECFDF5] to-[#EFF6FF] border-[#00703C]/50 shadow-[0_4px_12px_-6px_rgba(0,75,155,0.32)]'
                                        : 'bg-gradient-to-r from-[#FFF7ED] to-[#FFEDD5]/45 border-[#FDBA74] shadow-[0_4px_12px_-6px_rgba(234,88,12,0.28)]'
                                      : isRizesporCat
                                        ? 'border-transparent hover:bg-[#ECFDF5]/70'
                                        : 'border-transparent hover:bg-[#FFF7ED]/70'
                                  }`}
                                >
                                  <MenuThumbnail
                                    imageUrl={previewProduct?.imageUrl}
                                    alt={cat.name}
                                    size={48}
                                    fallbackIcon={cat.icon}
                                    className={`relative w-12 h-12 rounded-xl shrink-0 border transition-colors duration-150 ${
                                      isSelected || isHovered
                                        ? isRizesporCat
                                          ? 'border-[#00703C]'
                                          : 'border-[#FB923C]'
                                        : 'border-[#E2E8F0] bg-[#FFF7ED]'
                                    }`}
                                    imgClassName="transition-transform duration-200 group-hover/cat:scale-105"
                                  />

                                  <span className="min-w-0 flex-1">
                                    <span className="flex items-center justify-between gap-1.5">
                                      <span
                                        className={`text-[13.5px] font-bold truncate transition-colors ${
                                          isSelected || isHovered
                                            ? isRizesporCat
                                              ? 'text-[#00703C]'
                                              : 'text-[#C2410C]'
                                            : 'text-[#0F172A]'
                                        }`}
                                      >
                                        {cat.name}
                                      </span>
                                      <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums shrink-0 transition-colors ${
                                          isSelected || isHovered
                                            ? isRizesporCat
                                              ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] text-white'
                                              : 'bg-[#EA580C] text-white'
                                            : 'bg-[#F1F5F9] text-[#64748B]'
                                        }`}
                                      >
                                        {count}
                                      </span>
                                    </span>
                                    {cat.subtitle && (
                                      <span className="block text-[11.5px] text-[#64748B] leading-snug mt-0.5 line-clamp-1">
                                        {cat.subtitle}
                                      </span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {/* Right: Appetizing Live Spotlight Products */}
                          {spotlightProducts.length > 0 && (
                            <div
                              className={`hidden lg:flex flex-col justify-between p-3.5 border-l transition-colors ${
                                hoveredCategory === 'Rizespor'
                                  ? 'bg-[#EEF5F2] border-[#00703C]/25'
                                  : 'bg-[#FFFBF7] border-[#FED7AA]/50'
                              }`}
                            >
                              <div>
                                <div className="flex items-center justify-between px-1 mb-2.5">
                                  <span
                                    className={`text-[11px] font-bold uppercase tracking-wider ${
                                      hoveredCategory === 'Rizespor'
                                        ? 'text-[#00703C]'
                                        : 'text-[#C2410C]'
                                    }`}
                                  >
                                    {hoveredCategory ? hoveredCategory : 'Çok Sevilen Lezzetler'}
                                  </span>
                                  <Sparkles
                                    className={`w-3.5 h-3.5 ${
                                      hoveredCategory === 'Rizespor'
                                        ? 'text-[#00703C]'
                                        : 'text-[#F97316]'
                                    }`}
                                  />
                                </div>

                                <div className="space-y-2">
                                  {spotlightProducts.map((product) => {
                                    const matchedCat = categories.find(
                                      (c) => c.name === product.category,
                                    );
                                    const isRizesporProd = product.category === 'Rizespor';
                                    const isWomenCraftProd = isWomenCraftProduct(product);
                                    return (
                                      <button
                                        key={product.id}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => {
                                          setCatalogMenuOpen(false);
                                          setHoveredCategory(null);
                                          if (onSelectProduct) {
                                            onSelectProduct(product);
                                          } else {
                                            handleCategoryPick(product.category);
                                          }
                                        }}
                                        className={`group/prod w-full flex items-center gap-2.5 p-2 rounded-xl border transition-colors duration-150 text-left cursor-pointer ${
                                          isRizesporProd
                                            ? 'rizespor-card-unified rizespor-panel-jersey-row'
                                            : 'bg-white border-[#F1F5F9] hover:border-[#FDBA74] hover:shadow-[0_4px_12px_-6px_rgba(234,88,12,0.28)]'
                                        }`}
                                      >
                                        <MenuThumbnail
                                          imageUrl={product.imageUrl}
                                          alt={product.title}
                                          size={56}
                                          fallbackIcon={matchedCat?.icon}
                                          className={`w-14 h-14 rounded-lg shrink-0 border ${
                                            isRizesporProd
                                              ? 'border-white/70 bg-white keep-light'
                                              : 'border-[#E2E8F0]/70 bg-[#FFF7ED]'
                                          }`}
                                          imgClassName="transition-transform duration-200 group-hover/prod:scale-105"
                                        />
                                        <div className="min-w-0 flex-1">
                                          {(product.badge || isWomenCraftProd) && (
                                            <div className="flex flex-wrap items-center gap-1 mb-0.5">
                                              {isWomenCraftProd && (
                                                <WomenCraftBadge variant="inline" size="xs" />
                                              )}
                                              {product.badge && (
                                                <span
                                                  className={`inline-block px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                                                    isRizesporProd
                                                      ? 'rizespor-badge'
                                                      : 'bg-[#FFF7ED] text-[#EA580C]'
                                                  }`}
                                                >
                                                  {product.badge}
                                                </span>
                                              )}
                                            </div>
                                          )}
                                          <p
                                            className={`text-xs font-semibold line-clamp-2 leading-tight transition-colors ${
                                              isRizesporProd
                                                ? 'text-white group-hover/prod:text-[#86EFAC]'
                                                : 'text-[#0F172A] group-hover/prod:text-[#EA580C]'
                                            }`}
                                          >
                                            {product.title}
                                          </p>
                                          {(() => {
                                            const range = getProductPriceRange(product);
                                            return (
                                              <p
                                                className={`text-[12.5px] font-bold tabular-nums mt-1 ${
                                                  isRizesporProd
                                                    ? 'text-[#86EFAC]'
                                                    : 'text-[#EA580C]'
                                                }`}
                                              >
                                                {range.hasRange
                                                  ? `${formatTRY(range.min)} – ${formatTRY(range.max)}`
                                                  : formatTRY(range.min)}
                                              </p>
                                            );
                                          })()}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() =>
                                  handleCategoryPick(hoveredCategory ?? 'Tümü')
                                }
                                className={`mt-3 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                                  hoveredCategory === 'Rizespor'
                                    ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] text-white hover:brightness-110'
                                    : 'text-[#C2410C] bg-[#FFEDD5]/70 hover:bg-[#EA580C] hover:text-white'
                                }`}
                              >
                                <span>
                                  {hoveredCategory ? `${hoveredCategory} Gör` : 'Alışverişe Başla'}
                                </span>
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Appetizing Shopping Trust Footer */}
                        <div className="flex items-center justify-between gap-3 px-5 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0]/80 text-[11.5px] text-[#475569]">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <Truck className="w-3.5 h-3.5 text-[#EA580C]" />
                            <span>
                              <strong className="text-[#0F172A]">
                                {formatTRY(FREE_SHIPPING_THRESHOLD)}
                              </strong>{' '}
                              ve üzeri siparişlerde ücretsiz kargo
                            </span>
                          </span>
                          <span className="hidden sm:inline text-[#64748B]">
                            Doğrudan Rize üreticilerinden taze gönderim
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            if (item.id === 'women-project') {
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    btnRefs.current[item.id] = el;
                  }}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group/women relative z-10 inline-flex items-center gap-2 pl-2 py-1.5 rounded-full text-[13.5px] font-bold tracking-[-0.01em] whitespace-nowrap shrink-0 cursor-pointer transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BE123C] ${
                    searchOpen ? 'pr-2.5 lg:pr-4' : 'pr-4'
                  } ${
                    isActive
                      ? 'text-white'
                      : 'bg-gradient-to-b from-[#FFFFFF] via-[#FFF5F7] to-[#FFE4E6] text-[#9F1239] border border-[#FDA4AF] shadow-[0_3px_12px_-3px_rgba(190,18,60,0.26),inset_0_1px_0_rgba(255,255,255,0.92)] hover:border-[#E11D48] hover:text-[#BE123C] hover:shadow-[0_6px_18px_-4px_rgba(190,18,60,0.38)] hover:-translate-y-[0.5px]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center transition-all duration-200 group-hover/women:scale-105 ${
                      isActive
                        ? 'bg-white/22 text-white ring-1 ring-white/30'
                        : 'bg-gradient-to-br from-[#F43F5E] via-[#E11D48] to-[#BE123C] text-white shadow-[0_3px_10px_-2px_rgba(190,18,60,0.5)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 stroke-[2.2]" />
                  </span>
                  <span className={searchOpen ? 'hidden lg:inline' : ''}>{item.label}</span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                ref={(el) => {
                  btnRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative z-10 inline-flex items-center gap-2 pl-2 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] ${
                  searchOpen ? 'pr-2 lg:pr-4' : 'pr-4'
                } ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-[#334155] hover:text-[#C2410C]'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full inline-flex items-center justify-center transition-colors duration-200 ${
                    isActive ? 'bg-white/20 text-white' : item.iconBadgeClass
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <span className={searchOpen ? 'hidden lg:inline' : ''}>{item.label}</span>
              </button>
            );
          })}

          {/* Expandable Inline Search Bar & Button */}
          <form
            ref={searchWrapRef}
            onSubmit={handleSearchFormSubmit}
            role="search"
            className={`relative z-10 flex items-center rounded-full transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              searchOpen
                ? isRizesporTheme
                  ? 'bg-white border border-[#00703C]/50 shadow-[0_2px_10px_-3px_rgba(0,75,155,0.25)] pl-3 pr-1 py-0.5 gap-1.5'
                  : 'bg-white border border-[#FDBA74] shadow-[0_2px_10px_-3px_rgba(234,88,12,0.22)] pl-3 pr-1 py-0.5 gap-1.5'
                : 'bg-transparent border border-transparent'
            }`}
          >
            <div
              className={`flex items-center overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                searchOpen
                  ? 'w-[150px] lg:w-[195px] xl:w-[230px] opacity-100'
                  : 'w-0 opacity-0 pointer-events-none'
              }`}
            >
              <input
                ref={searchInputRef}
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Bal, çay, peynir ara..."
                aria-label="Ürün ara"
                tabIndex={searchOpen ? 0 : -1}
                className="w-full min-w-0 bg-transparent text-[13px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none py-1"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setLocalSearch('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Arama metnini temizle"
                  className="p-0.5 text-[#94A3B8] hover:text-[#475569] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {searchOpen ? (
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="submit"
                  aria-label="Ara"
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-white text-xs font-semibold shadow-xs hover:brightness-105 active:scale-95 transition-all cursor-pointer whitespace-nowrap ${
                    isRizesporTheme
                      ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B]'
                      : 'bg-gradient-to-b from-[#F97316] to-[#EA580C]'
                  }`}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Ara</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseSearch}
                  aria-label="Aramayı kapat"
                  className="w-6 h-6 rounded-full text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleOpenSearch}
                aria-label="Arama çubuğunu aç"
                aria-expanded={false}
                className="inline-flex items-center gap-2 pl-2 pr-4 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer text-[#334155] hover:text-[#C2410C] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
              >
                <span className="w-6 h-6 rounded-full inline-flex items-center justify-center bg-[#E0F2FE] text-[#0284C7] transition-colors duration-200">
                  <Search className="w-3.5 h-3.5" />
                </span>
                <span>Ara</span>
              </button>
            )}
          </form>
        </nav>

        {/* Zone 3: Theme switcher + Auth CTA + Cart pill button + Mobile menu trigger */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="hidden lg:block">
            <ThemeToggle />
          </div>
          {!isLoggedIn && onOpenAuth && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenAuth();
              }}
              aria-label="Giriş Yap veya Kayıt Ol"
              className={`btn-outline-accent rounded-full inline-flex items-center justify-center gap-1.5 w-8 h-8 sm:w-auto sm:h-[38px] sm:px-3.5 text-xs sm:text-[13px] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                isRizesporTheme
                  ? 'focus-visible:ring-[#00703C] dark:focus-visible:ring-[#34D399] dark:focus-visible:ring-offset-[#0E1418]'
                  : 'focus-visible:ring-[#EA580C] dark:focus-visible:ring-offset-[#121212]'
              }`}
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span className={searchOpen ? 'hidden xl:inline' : 'hidden lg:inline'}>
                Giriş Yap / Kayıt Ol
              </span>
              <span
                className={searchOpen ? 'hidden sm:inline xl:hidden' : 'hidden sm:inline lg:hidden'}
              >
                Giriş Yap
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenCart();
            }}
            aria-current={activeView === 'cart' ? 'page' : undefined}
            className={`btn-dark inline-flex items-center justify-center gap-1.5 sm:gap-2 h-8 sm:h-[38px] pl-2.5 sm:pl-4 pr-1.5 sm:pr-2.5 text-xs sm:text-sm whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
              isRizesporTheme
                ? `focus-visible:ring-[#00703C] ${
                    activeView === 'cart'
                      ? 'ring-2 ring-[#00703C] ring-offset-2'
                      : ''
                  }`
                : `focus-visible:ring-[#EA580C] ${
                    activeView === 'cart'
                      ? 'ring-2 ring-[#EA580C] ring-offset-2'
                      : ''
                  }`
            }`}
          >
            <ShoppingBag className="w-4 h-4 opacity-95 shrink-0" />
            <span className="hidden sm:inline">Sepet</span>
            <span className="inline-flex items-center justify-center min-w-[20px] h-5 sm:min-w-[24px] sm:h-6 px-1 sm:px-1.5 rounded-full bg-white/20 text-[11px] sm:text-[12px] font-semibold tabular-nums">
              {cartCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() =>
              setMobileOpen((prev) => {
                if (prev) setMobileCatsOpen(false);
                return !prev;
              })
            }
            aria-label={mobileOpen ? 'Menüyü kapat' : 'Menüyü aç'}
            aria-expanded={mobileOpen}
            className={`lg:hidden w-8 h-8 sm:w-9 sm:h-9 rounded-full border shadow-xs flex items-center justify-center cursor-pointer transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
              isRizesporTheme
                ? mobileOpen
                  ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] border-[#005A34] text-white focus-visible:ring-[#00703C]'
                  : 'bg-[#ECFDF5] border-[#00703C]/35 text-[#006635] hover:bg-[#D1FAE5] focus-visible:ring-[#00703C]'
                : mobileOpen
                  ? 'bg-gradient-to-b from-[#F97316] to-[#EA580C] border-[#EA580C] text-white focus-visible:ring-[#EA580C]'
                  : 'bg-[#FFF5EB] border-[#FED7AA] text-[#C2410C] hover:bg-[#FFEDD5] focus-visible:ring-[#EA580C]'
            }`}
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile & tablet sleek dropdown navigation drawer (closed by default) */}
      {mobileOpen && (
        <nav
          aria-label="Mobil gezinme"
          className={`lg:hidden border-t backdrop-blur-xl px-4 py-3 shadow-[0_12px_24px_-12px_rgba(15,23,42,0.12)] ${
            isRizesporTheme
              ? 'border-[#00703C]/20 bg-[#EEF5F2]/96'
              : 'border-[#FED7AA]/65 bg-[#FEFCFA]/96'
          }`}
        >
          <div className="grid grid-cols-1 gap-1">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                activeView === item.id || (activeView === 'product' && item.id === 'catalog');

              if (item.id === 'catalog') {
                return (
                  <div key={item.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setMobileCatsOpen((prev) => !prev)}
                      aria-current={isActive ? 'page' : undefined}
                      aria-expanded={mobileCatsOpen}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer text-left ${
                        isActive
                          ? isRizesporTheme
                            ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] text-white font-semibold'
                            : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                          : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                      }`}
                    >
                      <span
                        className={`w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 ${
                          isActive && isRizesporTheme
                            ? 'bg-white/20 text-white'
                            : item.iconBadgeClass
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span>{item.label}</span>
                      <span
                        className={`ml-auto text-[11px] tabular-nums ${
                          isActive && isRizesporTheme ? 'text-white/85' : 'text-[#64748B]'
                        }`}
                      >
                        {categoryCounts['Tümü']}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                          isActive && isRizesporTheme ? 'text-white/90' : 'text-[#64748B]'
                        } ${mobileCatsOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {mobileCatsOpen && (
                      <div className="pl-3 pr-1 pb-1 grid grid-cols-1 gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleCategoryPick('Tümü')}
                          className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer text-left transition-colors ${
                            activeView === 'catalog' && selectedCategory === 'Tümü'
                              ? 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                              : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                          }`}
                        >
                          <span>Tüm Ürünler</span>
                          <span className="tabular-nums text-[11px] text-[#64748B]">
                            {categoryCounts['Tümü']}
                          </span>
                        </button>
                        {categories.map((cat) => {
                          const CatIcon = getCategoryIcon(cat.icon);
                          const isSelected =
                            activeView === 'catalog' && selectedCategory === cat.name;
                          const isRizesporCat = cat.name === 'Rizespor';
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handleCategoryPick(cat.name)}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer text-left transition-colors ${
                                isSelected
                                  ? isRizesporCat
                                    ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] text-white font-semibold'
                                    : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                                  : isRizesporCat
                                    ? 'text-[#00703C] hover:bg-[#ECFDF5]'
                                    : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <CatIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{cat.name}</span>
                              </span>
                              <span
                                className={`tabular-nums text-[11px] shrink-0 ${
                                  isSelected && isRizesporCat ? 'text-white/85' : 'text-[#64748B]'
                                }`}
                              >
                                {categoryCounts[cat.name] ?? 0}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              if (item.id === 'women-project') {
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition-colors cursor-pointer text-left ${
                      isActive
                        ? 'bg-[#BE123C] border-[#BE123C] text-white'
                        : 'bg-gradient-to-r from-[#FFF1F2] to-[#FFE4E6]/75 border-[#FECDD3] text-[#9F1239]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-gradient-to-br from-[#F43F5E] to-[#BE123C] text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </span>
                    <span
                      className={`text-[11px] font-medium whitespace-nowrap ${
                        isActive ? 'text-white/90' : 'text-[#BE123C]'
                      }`}
                    >
                      Destek Projesi
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer text-left ${
                    isActive
                      ? isRizesporTheme
                        ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B] text-white font-semibold'
                        : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                      : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center shrink-0 ${
                      isActive && isRizesporTheme ? 'bg-white/20 text-white' : item.iconBadgeClass
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          {!isLoggedIn && onOpenAuth && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onOpenAuth();
              }}
              className="mt-2.5 w-full btn-outline-accent flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>Giriş Yap / Kayıt Ol</span>
            </button>
          )}
          <div
            className={`mt-3 pt-3 border-t ${
              isRizesporTheme ? 'border-[#00703C]/20 dark:border-[#34D399]/20' : 'border-[#E2E8F0]'
            }`}
          >
            <p className="text-[11px] font-medium text-[#64748B] px-1 mb-2">Görünüm Modu</p>
            <ThemeSegmentedControl />
          </div>
        </nav>
      )}
    </header>
  );
}
