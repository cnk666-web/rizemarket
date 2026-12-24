import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Heart,
  LayoutGrid,
  List,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Snowflake,
  Truck,
  X,
} from 'lucide-react';
import type { Product, ProductCategory } from '../types';
import { CATEGORIES, FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { formatTRY } from '../lib/firebase';
import { ProductVisual } from './ProductVisual';

interface CatalogViewProps {
  products: Product[];
  selectedCategory: 'Tümü' | ProductCategory;
  onCategoryChange: (category: 'Tümü' | ProductCategory) => void;
  wishlistIds: Set<string>;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onSelectProduct: (product: Product) => void;
  onBackToHome: () => void;
}

type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'title-asc' | 'title-desc';

const PRICE_PRESETS: { label: string; min: string; max: string }[] = [
  { label: '₺0 – ₺500', min: '0', max: '500' },
  { label: '₺500 – ₺1.000', min: '500', max: '1000' },
  { label: '₺1.000 – ₺2.000', min: '1000', max: '2000' },
  { label: '₺2.000+', min: '2000', max: '' },
];

export function CatalogView({
  products,
  selectedCategory,
  onCategoryChange,
  wishlistIds,
  onToggleWishlist,
  onAddToCart,
  onSelectProduct,
  onBackToHome,
}: CatalogViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [appliedMin, setAppliedMin] = useState<number | null>(null);
  const [appliedMax, setAppliedMax] = useState<number | null>(null);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [freeShippingOnly, setFreeShippingOnly] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<string>('');

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openSections, setOpenSections] = useState({
    category: true,
    price: true,
    availability: true,
    badge: true,
  });

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: activeProducts.length };
    for (const p of activeProducts) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [activeProducts]);

  const availableBadges = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of activeProducts) {
      const b = p.badge.trim();
      if (b) counts.set(b, (counts.get(b) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeProducts.filter((product) => {
      if (selectedCategory !== 'Tümü' && product.category !== selectedCategory) return false;
      if (appliedMin !== null && product.price < appliedMin) return false;
      if (appliedMax !== null && product.price > appliedMax) return false;
      if (inStockOnly && product.stock <= 0) return false;
      if (freeShippingOnly && product.price < FREE_SHIPPING_THRESHOLD) return false;
      if (selectedBadge && product.badge.trim() !== selectedBadge) return false;
      if (q) {
        const haystack =
          `${product.title} ${product.category} ${product.description} ${product.material} ${product.badge} ${product.sku}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    switch (sortBy) {
      case 'price-asc':
        sorted.sort((a, b) => a.price - b.price);
        break;
      case 'price-desc':
        sorted.sort((a, b) => b.price - a.price);
        break;
      case 'title-asc':
        sorted.sort((a, b) => a.title.localeCompare(b.title, 'tr'));
        break;
      case 'title-desc':
        sorted.sort((a, b) => b.title.localeCompare(a.title, 'tr'));
        break;
      default:
        sorted.sort((a, b) => Number(b.featured) - Number(a.featured));
        break;
    }
    return sorted;
  }, [
    activeProducts,
    selectedCategory,
    appliedMin,
    appliedMax,
    inStockOnly,
    freeShippingOnly,
    selectedBadge,
    searchQuery,
    sortBy,
  ]);

  const activeFilterCount =
    (selectedCategory !== 'Tümü' ? 1 : 0) +
    (appliedMin !== null || appliedMax !== null ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (freeShippingOnly ? 1 : 0) +
    (selectedBadge ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  function applyPriceFilter() {
    const parsedMin = minPrice.trim() !== '' ? Math.max(0, Number(minPrice)) : null;
    const parsedMax = maxPrice.trim() !== '' ? Math.max(0, Number(maxPrice)) : null;
    setAppliedMin(parsedMin !== null && !Number.isNaN(parsedMin) ? parsedMin : null);
    setAppliedMax(parsedMax !== null && !Number.isNaN(parsedMax) ? parsedMax : null);
  }

  function applyPreset(min: string, max: string) {
    setMinPrice(min);
    setMaxPrice(max);
    setAppliedMin(min !== '' ? Number(min) : null);
    setAppliedMax(max !== '' ? Number(max) : null);
  }

  function clearAllFilters() {
    onCategoryChange('Tümü');
    setSearchQuery('');
    setMinPrice('');
    setMaxPrice('');
    setAppliedMin(null);
    setAppliedMax(null);
    setInStockOnly(false);
    setFreeShippingOnly(false);
    setSelectedBadge('');
    setSortBy('featured');
  }

  function toggleSection(key: keyof typeof openSections) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  const filterSidebarContent = (
    <div className="divide-y divide-[#E2E8F0] text-xs">
      {/* Categories */}
      <div className="py-3.5 px-4">
        <button
          type="button"
          onClick={() => toggleSection('category')}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
        >
          <span>Kategoriler</span>
          {openSections.category ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" />
          )}
        </button>

        {openSections.category && (
          <ul className="mt-2.5 space-y-0.5">
            {CATEGORIES.map((category) => {
              const isActive = selectedCategory === category;
              return (
                <li key={category}>
                  <button
                    type="button"
                    onClick={() => {
                      onCategoryChange(category);
                      setMobileFilterOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                        : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    <span className="truncate">{category}</span>
                    <span
                      className={`text-[11px] tabular-nums shrink-0 ${
                        isActive ? 'text-[#1D4ED8]' : 'text-[#64748B]'
                      }`}
                    >
                      {categoryCounts[category] || 0}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Price Range */}
      <div className="py-3.5 px-4">
        <button
          type="button"
          onClick={() => toggleSection('price')}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
        >
          <span>Fiyat Aralığı</span>
          {openSections.price ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" />
          )}
        </button>

        {openSections.price && (
          <div className="mt-2.5 space-y-2.5">
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                value={minPrice}
                onChange={(e) => setMinPrice(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && applyPriceFilter()}
                placeholder="En az"
                aria-label="En düşük fiyat"
                className="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
              />
              <span className="text-[#94A3B8]">–</span>
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && applyPriceFilter()}
                placeholder="En çok"
                aria-label="En yüksek fiyat"
                className="w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#1D4ED8]"
              />
              <button
                type="button"
                onClick={() => {
                  applyPriceFilter();
                  setMobileFilterOpen(false);
                }}
                aria-label="Fiyat filtresini uygula"
                className="px-2.5 py-1.5 rounded-lg bg-[#0F172A] text-[#FFFFFF] text-[11px] font-medium hover:bg-[#1E293B] cursor-pointer shrink-0"
              >
                Ara
              </button>
            </div>

            <div className="space-y-1">
              {PRICE_PRESETS.map((preset) => {
                const isSelected =
                  appliedMin === (preset.min !== '' ? Number(preset.min) : null) &&
                  appliedMax === (preset.max !== '' ? Number(preset.max) : null);
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      applyPreset(preset.min, preset.max);
                      setMobileFilterOpen(false);
                    }}
                    className={`w-full text-left px-2 py-1.5 rounded-md tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                        : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Availability & Shipping */}
      <div className="py-3.5 px-4">
        <button
          type="button"
          onClick={() => toggleSection('availability')}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
        >
          <span>Kargo ve Stok</span>
          {openSections.availability ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" />
          )}
        </button>

        {openSections.availability && (
          <div className="mt-2.5 space-y-2.5">
            <label className="flex items-center gap-2 cursor-pointer text-[#334155] hover:text-[#0F172A]">
              <input
                type="checkbox"
                checked={inStockOnly}
                onChange={(e) => setInStockOnly(e.target.checked)}
                className="w-4 h-4 rounded accent-[#1D4ED8] cursor-pointer"
              />
              <span>Sadece stokta olanlar</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#334155] hover:text-[#0F172A]">
              <input
                type="checkbox"
                checked={freeShippingOnly}
                onChange={(e) => setFreeShippingOnly(e.target.checked)}
                className="w-4 h-4 rounded accent-[#1D4ED8] cursor-pointer"
              />
              <span>Ücretsiz kargo ({formatTRY(FREE_SHIPPING_THRESHOLD)}+)</span>
            </label>
          </div>
        )}
      </div>

      {/* Badges / Highlights */}
      {availableBadges.length > 0 && (
        <div className="py-3.5 px-4">
          <button
            type="button"
            onClick={() => toggleSection('badge')}
            className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
          >
            <span>Ürün Özellikleri</span>
            {openSections.badge ? (
              <ChevronUp className="w-4 h-4 text-[#64748B]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#64748B]" />
            )}
          </button>

          {openSections.badge && (
            <div className="mt-2.5 space-y-1">
              {availableBadges.map(([badge, count]) => {
                const active = selectedBadge === badge;
                return (
                  <button
                    key={badge}
                    type="button"
                    onClick={() => {
                      setSelectedBadge(active ? '' : badge);
                      setMobileFilterOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] font-semibold'
                        : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    <span className="truncate">{badge}</span>
                    <span className="text-[11px] tabular-nums shrink-0 opacity-75">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeFilterCount > 0 && (
        <div className="p-4">
          <button
            type="button"
            onClick={clearAllFilters}
            className="btn-secondary w-full py-2 text-xs"
          >
            Filtreleri Temizle ({activeFilterCount})
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="max-w-[1280px] mx-auto px-4 md:px-10 pt-3.5 pb-6 md:pt-4 md:pb-8 space-y-5">
      {/* Category Heading */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="font-display text-2xl sm:text-[26px] font-semibold text-[#0F172A]">
          {selectedCategory === 'Tümü' ? 'Tüm Rize Ürünleri' : selectedCategory}
        </h1>
        <p className="text-xs text-[#475569] tabular-nums">
          <span className="font-semibold text-[#0F172A]">{filteredProducts.length}</span> ürün
          listeleniyor
        </p>
      </div>

      {/* Main Hepsiburada-Style 2-Column Listing Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-5 items-start">
        {/* Left Filter Sidebar (Desktop) */}
        <aside
          aria-label="Ürün filtreleri"
          className="hidden lg:block sticky top-[84px] rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>Filtrele</span>
            </span>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              >
                Temizle
              </button>
            )}
          </div>
          {filterSidebarContent}
        </aside>

        {/* Right Products Area */}
        <div className="min-w-0 space-y-4">
          {/* Top Search, Filter Trigger (mobile), Sort & View Toggle Bar */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              {/* Inline catalog search */}
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ürün, malzeme veya kategori ara..."
                  className="w-full pl-9 pr-8 py-2 rounded-lg text-xs sm:text-sm bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Aramayı temizle"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {/* Mobile filter button */}
                <button
                  type="button"
                  onClick={() => setMobileFilterOpen(true)}
                  className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>Filtrele</span>
                  {activeFilterCount > 0 && (
                    <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[#1D4ED8] text-white text-[10px] font-semibold tabular-nums">
                      {activeFilterCount}
                    </span>
                  )}
                </button>

                {/* Sort dropdown */}
                <select
                  aria-label="Sıralama ölçütü"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="flex-1 sm:flex-none px-3 py-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#1D4ED8] cursor-pointer"
                >
                  <option value="featured">Önerilen Sıralama</option>
                  <option value="price-asc">En Düşük Fiyat</option>
                  <option value="price-desc">En Yüksek Fiyat</option>
                  <option value="title-asc">Ada Göre (A–Z)</option>
                  <option value="title-desc">Ada Göre (Z–A)</option>
                </select>

                {/* Grid / List View Switcher */}
                <div
                  role="group"
                  aria-label="Görünüm biçimi"
                  className="hidden sm:flex items-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Izgara görünümü"
                    aria-pressed={viewMode === 'grid'}
                    className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                      viewMode === 'grid'
                        ? 'bg-[#FFFFFF] text-[#1D4ED8] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-label="Liste görünümü"
                    aria-pressed={viewMode === 'list'}
                    className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                      viewMode === 'list'
                        ? 'bg-[#FFFFFF] text-[#1D4ED8] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Active removable filter chips */}
            {activeFilterCount > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E2E8F0]">
                {selectedCategory !== 'Tümü' && (
                  <button
                    type="button"
                    onClick={() => onCategoryChange('Tümü')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    <span>{selectedCategory}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {(appliedMin !== null || appliedMax !== null) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinPrice('');
                      setMaxPrice('');
                      setAppliedMin(null);
                      setAppliedMax(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] tabular-nums cursor-pointer"
                  >
                    <span>
                      {appliedMin !== null ? `₺${appliedMin}` : '₺0'} –{' '}
                      {appliedMax !== null ? `₺${appliedMax}` : 'Üzeri'}
                    </span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {inStockOnly && (
                  <button
                    type="button"
                    onClick={() => setInStockOnly(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    <span>Stokta Olanlar</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {freeShippingOnly && (
                  <button
                    type="button"
                    onClick={() => setFreeShippingOnly(false)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    <span>Ücretsiz Kargo</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {selectedBadge && (
                  <button
                    type="button"
                    onClick={() => setSelectedBadge('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    <span>{selectedBadge}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] text-[11px] font-medium text-[#1D4ED8] cursor-pointer"
                  >
                    <span>“{searchQuery.trim()}”</span>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Product Grid / List */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-12 text-center space-y-3">
              <p className="font-display text-lg font-medium text-[#0F172A]">
                Aradığınız kriterlere uygun ürün bulunamadı.
              </p>
              <p className="text-xs sm:text-sm text-[#475569]">
                Fiyat aralığını genişletebilir veya aktif filtreleri temizleyebilirsiniz.
              </p>
              <button
                type="button"
                onClick={clearAllFilters}
                className="btn-primary px-5 py-2.5 text-xs"
              >
                Tüm Ürünleri Göster
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((product) => {
                const wishlisted = wishlistIds.has(product.id);
                const freeShip = product.price >= FREE_SHIPPING_THRESHOLD;
                return (
                  <article
                    key={product.id}
                    className="group bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-2.5 sm:p-3 flex flex-col justify-between transition-all duration-200 hover:border-[#94A3B8] hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.18)] min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="relative mb-2.5 rounded-lg overflow-hidden bg-[#F8FAFC]">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product)}
                          className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                        >
                          <ProductVisual
                            imageUrl={product.imageUrl}
                            svgVariant={product.svgVariant}
                            title={product.title}
                            category={product.category}
                            className="aspect-square w-full"
                          />
                        </button>
                        {product.badge && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/85 text-[#FFFFFF] text-[10px] font-medium">
                            {product.badge}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(product.id)}
                          aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                          className={`absolute top-2 right-2 w-8 h-8 rounded-full bg-[#FFFFFF]/92 backdrop-blur-sm border border-[#E2E8F0] shadow-xs flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
                            wishlisted ? 'text-[#1D4ED8]' : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                        </button>
                      </div>

                      <p className="text-[11px] text-[#64748B] truncate mb-0.5">
                        <span className="font-semibold text-[#1D4ED8]">rizemarket.net</span> ·{' '}
                        {product.category}
                      </p>

                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="text-left block w-full cursor-pointer"
                      >
                        <h2 className="font-display text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem] group-hover:text-[#1D4ED8] transition-colors">
                          {product.title}
                        </h2>
                      </button>

                      <p className="mt-1.5 text-[11px] text-[#475569] inline-flex items-center gap-1">
                        {freeShip ? (
                          <>
                            <Truck className="w-3 h-3 text-[#1D4ED8] shrink-0" />
                            <span className="text-[#1D4ED8] font-medium">Ücretsiz kargo</span>
                          </>
                        ) : product.category === 'Peynir & Tereyağı' ? (
                          <>
                            <Snowflake className="w-3 h-3 text-[#1D4ED8] shrink-0" />
                            <span>Soğuk zincir teslimat</span>
                          </>
                        ) : (
                          <>
                            <Clock className="w-3 h-3 text-[#64748B] shrink-0" />
                            <span>Aynı gün hazırlık</span>
                          </>
                        )}
                      </p>
                    </div>

                    <div className="pt-2.5 mt-2.5 border-t border-[#E2E8F0] space-y-2">
                      <p className="font-mono text-base font-bold tabular-nums text-[#0F172A]">
                        {formatTRY(product.price)}
                      </p>
                      <button
                        type="button"
                        disabled={product.stock <= 0}
                        onClick={() =>
                          onAddToCart(product, product.variants[0] || 'Standart', 1)
                        }
                        className="btn-outline-accent w-full py-2 px-2.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        {product.stock > 0 && <ShoppingBag className="w-3.5 h-3.5 shrink-0" />}
                        <span>{product.stock > 0 ? 'Sepete Ekle' : 'Tükendi'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredProducts.map((product) => {
                const wishlisted = wishlistIds.has(product.id);
                const freeShip = product.price >= FREE_SHIPPING_THRESHOLD;
                return (
                  <article
                    key={product.id}
                    className="group bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-3 flex flex-col sm:flex-row gap-4 transition-all duration-200 hover:border-[#94A3B8] hover:shadow-[0_4px_14px_-8px_rgba(15,23,42,0.16)]"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className="w-full sm:w-[136px] shrink-0 rounded-lg overflow-hidden bg-[#F8FAFC] cursor-pointer"
                    >
                      <ProductVisual
                        imageUrl={product.imageUrl}
                        svgVariant={product.svgVariant}
                        title={product.title}
                        category={product.category}
                        className="aspect-square w-full"
                      />
                    </button>

                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-[11px] text-[#64748B] mb-1">
                          <span className="font-semibold text-[#1D4ED8]">rizemarket.net</span>
                          <span>·</span>
                          <span>{product.category}</span>
                          {product.badge && (
                            <>
                              <span>·</span>
                              <span className="text-[#0F172A] font-medium">{product.badge}</span>
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(product)}
                          className="text-left block cursor-pointer"
                        >
                          <h2 className="font-display text-base font-semibold text-[#0F172A] group-hover:text-[#1D4ED8] transition-colors">
                            {product.title}
                          </h2>
                        </button>
                        <p className="text-xs text-[#475569] leading-relaxed line-clamp-2 mt-1">
                          {product.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#475569]">
                        <span className="font-mono">{product.dimensions}</span>
                        <span>·</span>
                        <span>
                          {freeShip
                            ? 'Ücretsiz kargo'
                            : product.category === 'Peynir & Tereyağı'
                              ? 'Soğuk zincir paketleme'
                              : 'Aynı gün hazırlık'}
                        </span>
                      </div>
                    </div>

                    <div className="sm:w-[175px] shrink-0 flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2.5 sm:border-l sm:border-[#E2E8F0] sm:pl-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#E2E8F0]">
                      <p className="font-mono text-lg font-bold tabular-nums text-[#0F172A]">
                        {formatTRY(product.price)}
                      </p>
                      <div className="flex items-center gap-2 w-auto sm:w-full">
                        <button
                          type="button"
                          disabled={product.stock <= 0}
                          onClick={() =>
                            onAddToCart(product, product.variants[0] || 'Standart', 1)
                          }
                          className="btn-primary flex-1 py-2 px-3.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                          <span>{product.stock > 0 ? 'Sepete Ekle' : 'Tükendi'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(product.id)}
                          aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                          className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${
                            wishlisted
                              ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#EFF6FF]'
                              : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFilterOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#0F172A]/50 backdrop-blur-xs flex justify-start"
          role="dialog"
          aria-modal="true"
          aria-label="Filtreler"
          onClick={() => setMobileFilterOpen(false)}
        >
          <div
            className="w-full max-w-[310px] h-full bg-[#FFFFFF] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 px-4 py-3.5 bg-[#FFFFFF] border-b border-[#E2E8F0] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#0F172A] inline-flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-[#1D4ED8]" />
                <span>Filtrele</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                aria-label="Filtreleri kapat"
                className="w-8 h-8 rounded-lg border border-[#E2E8F0] flex items-center justify-center text-[#0F172A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {filterSidebarContent}
          </div>
        </div>
      )}
    </div>
  );
}
