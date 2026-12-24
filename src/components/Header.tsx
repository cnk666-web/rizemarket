import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  Droplet,
  Gift,
  LayoutDashboard,
  Leaf,
  Menu,
  Milk,
  Package,
  ShoppingBag,
  Sparkles,
  Store,
  User,
  X,
} from 'lucide-react';
import type { ActiveView, ProductCategory } from '../types';
import { ThemeSegmentedControl, ThemeToggle } from './ThemeToggle';

interface HeaderProps {
  activeView: ActiveView;
  onNavigate: (view: ActiveView) => void;
  selectedCategory: 'Tümü' | ProductCategory;
  onSelectCategory: (category: 'Tümü' | ProductCategory) => void;
  categoryCounts: Record<'Tümü' | ProductCategory, number>;
  cartCount: number;
  onOpenCart: () => void;
}

const NAV_ITEMS: { id: ActiveView; label: string; icon: typeof Store }[] = [
  { id: 'catalog', label: 'Ürünler', icon: Store },
  { id: 'advisor', label: 'Danışman', icon: Sparkles },
  { id: 'orders', label: 'Siparişler', icon: Package },
  { id: 'admin', label: 'Yönetim', icon: LayoutDashboard },
  { id: 'account', label: 'Hesabım', icon: User },
];

const CATEGORY_META: {
  id: ProductCategory;
  label: string;
  subtitle: string;
  icon: typeof Droplet;
}[] = [
  {
    id: 'Bal & Kahvaltılık',
    label: 'Bal & Kahvaltılık',
    subtitle: 'Anzer, kestane balı, kavurma ve reçeller',
    icon: Droplet,
  },
  {
    id: 'Peynir & Tereyağı',
    label: 'Peynir & Tereyağı',
    subtitle: 'Yayık tereyağı, kolot ve yayla peynirleri',
    icon: Milk,
  },
  {
    id: 'Rize Çayı',
    label: 'Rize Çayı',
    subtitle: 'İlk hasat siyah çay ve yeşil çay çeşitleri',
    icon: Leaf,
  },
  {
    id: 'Hediyelik Eşya',
    label: 'Hediyelik Eşya',
    subtitle: 'Rize bezi, bakır sahan ve hediye setleri',
    icon: Gift,
  },
];

export function Header({
  activeView,
  onNavigate,
  selectedCategory,
  onSelectCategory,
  categoryCounts,
  cartCount,
  onOpenCart,
}: HeaderProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileCatsOpen, setMobileCatsOpen] = useState(true);
  const [catalogMenuOpen, setCatalogMenuOpen] = useState(false);

  const navRef = useRef<HTMLElement | null>(null);
  const catalogWrapRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const btnRefs = useRef<Partial<Record<ActiveView, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState<{ left: number; width: number; visible: boolean }>({
    left: 0,
    width: 0,
    visible: false,
  });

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
      closeTimerRef.current = null;
    }, 140);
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
        width: btnRect.width,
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
  }, [activeView]);

  function handleNavClick(view: ActiveView) {
    setMobileOpen(false);
    setCatalogMenuOpen(false);
    if (view === 'catalog') {
      onSelectCategory('Tümü');
      return;
    }
    onNavigate(view);
  }

  function handleCategoryPick(category: 'Tümü' | ProductCategory) {
    setMobileOpen(false);
    setCatalogMenuOpen(false);
    onSelectCategory(category);
  }

  return (
    <header
      className={`sticky top-0 z-40 transition-all duration-200 ${
        scrolled
          ? 'bg-white/80 backdrop-blur-xl border-b border-[#E2E8F0] shadow-[0_4px_20px_-8px_rgba(15,23,42,0.08)]'
          : 'bg-white/92 backdrop-blur-lg border-b border-[#E2E8F0]/80'
      }`}
    >
      <div className="max-w-[1280px] mx-auto px-4 md:px-10 h-[68px] flex items-center justify-between gap-4 md:gap-8">
        {/* Zone 1: Crisp emblem + brand wordmark */}
        <button
          type="button"
          onClick={() => handleNavClick('store')}
          className="group inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#2563EB] to-[#0F172A] text-white flex items-center justify-center shadow-[0_2px_8px_-2px_rgba(29,78,216,0.45),inset_0_1px_0_rgba(255,255,255,0.28)] transition-transform duration-200 group-hover:scale-105"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2.2">
              <path d="M4 17l6-9 4 6 2-3 4 6H4z" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
          </span>
          <span className="font-display text-lg md:text-[21px] font-bold tracking-tight text-[#0F172A]">
            rizemarket<span className="font-medium text-[#1D4ED8]">.net</span>
          </span>
        </button>

        {/* Zone 2: Floating segmented pill dock with GPU-sliding active pill */}
        <nav
          ref={navRef}
          aria-label="Ana gezinme"
          className="hidden md:flex relative items-center gap-0.5 p-1 rounded-full bg-[#F1F5F9]/90 border border-[#E2E8F0] shadow-[inset_0_1px_2px_rgba(15,23,42,0.04)]"
        >
          {/* Sliding active capsule */}
          <span
            aria-hidden="true"
            className={`absolute top-1 bottom-1 left-0 rounded-full bg-[#FFFFFF] border border-[#E2E8F0]/90 shadow-[0_2px_8px_-2px_rgba(15,23,42,0.12),0_1px_2px_rgba(15,23,42,0.05)] pointer-events-none transition-[transform,width,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              indicator.visible ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              width: indicator.width,
              transform: `translateX(${indicator.left}px)`,
            }}
          />

          {NAV_ITEMS.map((item) => {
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
                    className={`relative z-10 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                      isActive
                        ? 'text-[#0F172A] font-semibold'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 transition-colors duration-200 ${
                        isActive || catalogMenuOpen ? 'text-[#1D4ED8]' : 'text-[#64748B]'
                      }`}
                    />
                    <span>{item.label}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-[#64748B] transition-transform duration-200 ${
                        catalogMenuOpen ? 'rotate-180 text-[#1D4ED8]' : ''
                      }`}
                    />
                  </button>

                  {catalogMenuOpen && (
                    <div className="absolute left-0 top-full pt-2.5 z-50 w-[490px]">
                      <div
                        role="menu"
                        aria-label="Ürün kategorileri"
                        className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-[0_20px_44px_-12px_rgba(15,23,42,0.22)]"
                      >
                        <div className="flex items-center justify-between px-2.5 pb-2.5 mb-2 border-b border-[#E2E8F0]">
                          <div>
                            <p className="text-xs font-semibold text-[#0F172A]">Kategoriler</p>
                            <p className="text-[11px] text-[#64748B]">
                              Rize yaylalarından doğrudan yöresel lezzetler
                            </p>
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleCategoryPick('Tümü')}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#EFF6FF] text-[#1D4ED8] border border-[#DBEAFE] hover:bg-[#1D4ED8] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <span>Tüm Ürünler ({categoryCounts['Tümü']})</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          {CATEGORY_META.map((cat) => {
                            const CatIcon = cat.icon;
                            const isSelected =
                              activeView === 'catalog' && selectedCategory === cat.id;
                            const count = categoryCounts[cat.id] ?? 0;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                role="menuitem"
                                onClick={() => handleCategoryPick(cat.id)}
                                className={`group/cat flex items-start gap-3 p-2.5 rounded-xl text-left transition-colors cursor-pointer border ${
                                  isSelected
                                    ? 'bg-[#EFF6FF] border-[#DBEAFE]'
                                    : 'border-transparent hover:bg-[#F1F5F9]'
                                }`}
                              >
                                <span
                                  className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border transition-colors ${
                                    isSelected
                                      ? 'bg-[#FFFFFF] border-[#DBEAFE] text-[#1D4ED8]'
                                      : 'bg-[#F8FAFC] border-[#E2E8F0] text-[#475569] group-hover/cat:text-[#1D4ED8]'
                                  }`}
                                >
                                  <CatIcon className="w-4 h-4" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center justify-between gap-2">
                                    <span
                                      className={`text-[13px] font-semibold truncate ${
                                        isSelected ? 'text-[#1D4ED8]' : 'text-[#0F172A]'
                                      }`}
                                    >
                                      {cat.label}
                                    </span>
                                    <span className="text-[11px] font-medium tabular-nums text-[#64748B] shrink-0">
                                      {count}
                                    </span>
                                  </span>
                                  <span className="block text-[11px] text-[#64748B] leading-snug mt-0.5 line-clamp-2">
                                    {cat.subtitle}
                                  </span>
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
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
                className={`relative z-10 inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-[13px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] ${
                  isActive
                    ? 'text-[#0F172A] font-semibold'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 transition-colors duration-200 ${
                    isActive ? 'text-[#1D4ED8]' : 'text-[#64748B]'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Theme switcher + Cart pill button + Mobile menu trigger */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden md:block">
            <ThemeToggle />
          </div>
          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenCart();
            }}
            aria-current={activeView === 'cart' ? 'page' : undefined}
            className={`btn-dark inline-flex items-center gap-2 pl-3.5 sm:pl-4 pr-2 sm:pr-2.5 py-1.5 text-xs sm:text-sm whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] focus-visible:ring-offset-2 ${
              activeView === 'cart' ? 'ring-2 ring-[#1D4ED8] ring-offset-2' : ''
            }`}
          >
            <ShoppingBag className="w-4 h-4 opacity-90" />
            <span className="hidden sm:inline">Sepet</span>
            <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] sm:min-w-[24px] sm:h-6 px-1.5 rounded-full bg-white/15 text-[11px] sm:text-[12px] font-semibold tabular-nums">
              {cartCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Menüyü kapat' : 'Menüyü aç'}
            aria-expanded={mobileOpen}
            className="md:hidden w-9 h-9 rounded-full border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] shadow-xs flex items-center justify-center cursor-pointer transition-all active:scale-95"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile sleek dropdown navigation drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobil gezinme"
          className="md:hidden border-t border-[#E2E8F0] bg-white/95 backdrop-blur-xl px-4 py-3 shadow-[0_12px_24px_-12px_rgba(15,23,42,0.12)]"
        >
          <div className="grid grid-cols-1 gap-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                activeView === item.id || (activeView === 'product' && item.id === 'catalog');

              if (item.id === 'catalog') {
                return (
                  <div key={item.id} className="space-y-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleNavClick('catalog')}
                        aria-current={isActive ? 'page' : undefined}
                        className={`flex-1 flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer text-left ${
                          isActive
                            ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                            : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{item.label}</span>
                        <span className="ml-auto text-[11px] tabular-nums text-[#64748B]">
                          {categoryCounts['Tümü']}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setMobileCatsOpen((prev) => !prev)}
                        aria-label="Kategorileri aç veya kapat"
                        aria-expanded={mobileCatsOpen}
                        className="w-10 h-10 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${
                            mobileCatsOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>
                    {mobileCatsOpen && (
                      <div className="pl-3 pr-1 pb-1 grid grid-cols-1 gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleCategoryPick('Tümü')}
                          className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium cursor-pointer text-left transition-colors ${
                            activeView === 'catalog' && selectedCategory === 'Tümü'
                              ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                              : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                          }`}
                        >
                          <span>Tüm Ürünler</span>
                          <span className="tabular-nums text-[11px] text-[#64748B]">
                            {categoryCounts['Tümü']}
                          </span>
                        </button>
                        {CATEGORY_META.map((cat) => {
                          const CatIcon = cat.icon;
                          const isSelected =
                            activeView === 'catalog' && selectedCategory === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handleCategoryPick(cat.id)}
                              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium cursor-pointer text-left transition-colors ${
                                isSelected
                                  ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                                  : 'text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <CatIcon className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{cat.label}</span>
                              </span>
                              <span className="tabular-nums text-[11px] text-[#64748B] shrink-0">
                                {categoryCounts[cat.id] ?? 0}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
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
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                      : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 pt-3 border-t border-[#E2E8F0]">
            <p className="text-[11px] font-medium text-[#64748B] px-1 mb-2">Görünüm Modu</p>
            <ThemeSegmentedControl />
          </div>
        </nav>
      )}
    </header>
  );
}
