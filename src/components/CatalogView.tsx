import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Heart,
  LayoutGrid,
  Leaf,
  List,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Snowflake,
  Star,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import type { CartItem, CategoryRecord, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { formatTRY } from '../lib/firebase';
import {
  buildProductMetricsMap,
  SMART_SORT_OPTIONS,
  sortProductsSmartly,
  type ProductMetrics,
  type SmartSortMode,
} from '../lib/smartSort';
import { ProductVisual } from './ProductVisual';
import { isWomenCraftProduct } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import {
  getProductPriceRange,
  getProductVariantOptions,
  getVariantCompareAtPrice,
  getVariantOption,
} from '../lib/productVariants';
import { LiveViewersIndicator } from './LiveViewersIndicator';

interface CatalogViewProps {
  products: Product[];
  categories: CategoryRecord[];
  cart?: CartItem[];
  selectedCategory: 'Tümü' | ProductCategory;
  onCategoryChange: (category: 'Tümü' | ProductCategory) => void;
  wishlistIds: Set<string>;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onRemoveFromCart: (product: Product) => void;
  onSelectProduct: (product: Product) => void;
  onBackToHome: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
}

const INITIAL_VISIBLE_COUNT = 16;
const LOAD_MORE_STEP = 16;
const MAX_COMPARE_ITEMS = 3;

const PRICE_PRESETS: { label: string; min: string; max: string }[] = [
  { label: '₺0 – ₺500', min: '0', max: '500' },
  { label: '₺500 – ₺1.000', min: '500', max: '1000' },
  { label: '₺1.000 – ₺2.000', min: '1000', max: '2000' },
  { label: '₺2.000+', min: '2000', max: '' },
];

const RATING_THRESHOLDS: { value: number; label: string }[] = [
  { value: 4.8, label: '4,8 ve üzeri' },
  { value: 4.5, label: '4,5 ve üzeri' },
  { value: 4.0, label: '4,0 ve üzeri' },
];

interface CatalogCardProps {
  product: Product;
  metrics?: ProductMetrics;
  wishlisted: boolean;
  cartQtyByVariant: Map<string, number>;
  isCompared: boolean;
  compareDisabled: boolean;
  onSelectProduct: (product: Product) => void;
  onToggleWishlist: (productId: string) => void;
  onToggleCompare: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onRemoveFromCart: (product: Product) => void;
}

function renderDeliverySignal(
  product: Product,
  metrics?: ProductMetrics,
  onDarkJersey = false,
) {
  const isRizespor = product.category === 'Rizespor';
  if (metrics?.isFreeShipping) {
    return (
      <span
        title="Kargo Bedava"
        className={`inline-flex items-center gap-1 text-[11px] font-medium min-w-0 max-w-full ${
          onDarkJersey
            ? 'text-[#86EFAC]'
            : isRizespor
              ? 'text-[#006B38] dark:text-[#6EE7B7]'
              : 'text-[#EA580C]'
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
        onDarkJersey ? 'text-white/85' : 'text-[#475569]'
      }`}
    >
      <Truck
        className={`w-3 h-3 shrink-0 ${
          onDarkJersey
            ? 'text-[#93C5FD]'
            : isRizespor
              ? 'text-[#004B9B] dark:text-[#60A5FA]'
              : 'text-[#64748B]'
        }`}
      />
      <span className="truncate min-w-0">12:00’den önce bugün kargoda</span>
    </span>
  );
}

function CatalogGridCard({
  product,
  metrics,
  wishlisted,
  cartQtyByVariant,
  isCompared,
  compareDisabled,
  onSelectProduct,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onRemoveFromCart,
}: CatalogCardProps) {
  const variantOptions = useMemo(() => getProductVariantOptions(product), [product]);
  const [selectedVariant, setSelectedVariant] = useState(
    variantOptions[0]?.label || product.variants[0] || 'Standart',
  );

  useEffect(() => {
    setSelectedVariant(variantOptions[0]?.label || product.variants[0] || 'Standart');
  }, [product, variantOptions]);

  const selectedOption = getVariantOption(product, selectedVariant);
  const activePrice = selectedOption.price;
  const activeStock = selectedOption.stock;
  const activeCompareAt = getVariantCompareAtPrice(product, selectedVariant);
  const inCartQty = cartQtyByVariant.get(`${product.id}::${selectedVariant}`) ?? 0;
  const avgFormatted = (metrics?.avgRating ?? 4.8).toFixed(1).replace('.', ',');
  const reviewCount = metrics?.reviewCount ?? 4;
  const isRizespor = product.category === 'Rizespor';
  const isWomenCraft = isWomenCraftProduct(product);

  if (isRizespor) {
    return (
      <article className="group rizespor-card-unified border rounded-xl flex flex-col min-w-0">
        {/* Seamless Woven Çaykur Rizespor Çubuklu Jersey Photo Stage */}
        <div className="p-2.5 sm:p-3">
          <div className="relative rounded-lg overflow-hidden bg-[#FFFFFF] keep-light rizespor-photo-frame">
            <button
              type="button"
              onClick={() => onSelectProduct(product)}
              className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EFAC]"
            >
              <ProductVisual
                imageUrl={product.imageUrl}
                svgVariant={product.svgVariant}
                title={product.title}
                category={product.category}
                size="card"
                className="aspect-square w-full"
              />
            </button>

            {product.badge && (
              <span className="rizespor-badge absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-medium tracking-tight max-w-[calc(100%-3rem)] truncate pointer-events-none">
                {product.badge}
              </span>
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
              onClick={() => onSelectProduct(product)}
              className="text-left block w-full cursor-pointer"
            >
              <h2 className="font-display text-[13px] sm:text-sm font-medium text-white leading-snug line-clamp-2 min-h-[2.45rem] transition-colors group-hover:text-[#BBF7D0]">
                {product.title}
              </h2>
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
              {renderDeliverySignal(product, metrics, true)}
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
                      onClick={() => setSelectedVariant(opt.label)}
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

            <div className="flex items-stretch gap-1 sm:gap-1.5">
              {inCartQty > 0 && activeStock > 0 ? (
                <>
                  <button
                    type="button"
                    onClick={() => onAddToCart(product, selectedVariant, 1)}
                    className="flex-1 min-w-0 py-2 px-1.5 sm:px-2 text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap rizespor-btn-jersey-active"
                  >
                    <Check className="hidden sm:block w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums truncate">
                      Sepette ({inCartQty})<span className="hidden md:inline"> · +1</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveFromCart(product)}
                    aria-label={`${product.title} ürününü sepetten kaldır`}
                    title="Sepetten kaldır"
                    className="w-8 sm:w-9 shrink-0 rounded-xl border border-white/30 bg-white/12 text-white/95 hover:bg-[#DC2626] hover:border-[#FCA5A5] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={activeStock <= 0}
                  onClick={() => onAddToCart(product, selectedVariant, 1)}
                  className="flex-1 min-w-0 py-2 px-1.5 sm:px-2.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap rizespor-btn-jersey"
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

              <button
                type="button"
                disabled={!isCompared && compareDisabled}
                onClick={() => onToggleCompare(product.id)}
                aria-label={isCompared ? 'Karşılaştırmadan çıkar' : 'Karşılaştır'}
                aria-pressed={isCompared}
                title={
                  isCompared
                    ? 'Karşılaştırmadan çıkar'
                    : compareDisabled
                      ? `En fazla ${MAX_COMPARE_ITEMS} ürün karşılaştırılabilir`
                      : 'Karşılaştır'
                }
                className={`w-8 sm:w-9 shrink-0 rounded-xl border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isCompared
                    ? 'border-[#86EFAC] bg-[#00944E]/55 text-white'
                    : 'border-white/30 bg-white/12 text-white/90 hover:border-[#86EFAC]/75 hover:bg-white/22 hover:text-white'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group border rounded-xl flex flex-col justify-between transition-[border-color,box-shadow] duration-200 min-w-0 overflow-hidden bg-[#FFFFFF] border-[#E2E8F0] p-2.5 sm:p-3 hover:border-[#EA580C]/55 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.16)]">
      <div className="min-w-0">
        {/* Square Product Image (default image only, card-sized compressed asset) */}
        <div className="relative mb-2.5 rounded-lg overflow-hidden bg-[#F8FAFC] ring-1 ring-inset ring-transparent transition-shadow duration-200 group-hover:ring-[#EA580C]/20">
          <button
            type="button"
            onClick={() => onSelectProduct(product)}
            className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
          >
            <ProductVisual
              imageUrl={product.imageUrl}
              svgVariant={product.svgVariant}
              title={product.title}
              category={product.category}
              size="card"
              className="aspect-square w-full"
            />
          </button>

          {product.badge && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/82 text-[#FFFFFF] text-[10px] font-medium tracking-tight max-w-[calc(100%-3rem)] truncate pointer-events-none">
              {product.badge}
            </span>
          )}

          {isWomenCraft && (
            <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
          )}

          <button
            type="button"
            onClick={() => onToggleWishlist(product.id)}
            aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
            aria-pressed={wishlisted}
            className={`absolute top-2 right-2 w-8 h-8 rounded-full bg-[#FFFFFF]/92 backdrop-blur-xs border border-[#E2E8F0] shadow-xs flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
              wishlisted ? 'text-[#EA580C]' : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
          </button>
        </div>

        {/* Unboxed Brand & Category Metadata */}
        <p className="text-[11px] text-[#64748B] truncate mb-1">
          <span className="font-semibold text-[#0F172A]">Rizeden</span>
          <span aria-hidden="true"> · </span>
          <span>{product.category}</span>
        </p>

        {/* 2-Line Product Title */}
        <button
          type="button"
          onClick={() => onSelectProduct(product)}
          className="text-left block w-full cursor-pointer"
        >
          <h2 className="font-display text-[13px] sm:text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem] transition-colors group-hover:text-[#EA580C]">
            {product.title}
          </h2>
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

        {/* Delivery / Freshness Signal */}
        <div className="mt-1.5 min-h-[1.1rem] min-w-0 flex items-center overflow-hidden">
          {renderDeliverySignal(product, metrics)}
        </div>
      </div>

      {/* Aligned Price Baseline, Interactive Variant Selector & CTA */}
      <div className="pt-2.5 mt-2.5 border-t border-[#E2E8F0] space-y-2 min-w-0">
        {variantOptions.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {variantOptions.slice(0, 3).map((opt) => {
              const isPicked = opt.label === selectedVariant;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => setSelectedVariant(opt.label)}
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

        <div className="flex items-stretch gap-1 sm:gap-1.5 min-w-0">
          {inCartQty > 0 && activeStock > 0 ? (
            <>
              <button
                type="button"
                onClick={() => onAddToCart(product, selectedVariant, 1)}
                className="flex-1 min-w-0 py-2 px-1.5 sm:px-2 text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap btn-primary"
              >
                <Check className="hidden sm:block w-3.5 h-3.5 shrink-0" />
                <span className="tabular-nums truncate">
                  Sepette ({inCartQty})<span className="hidden md:inline"> · +1</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => onRemoveFromCart(product)}
                aria-label={`${product.title} ürününü sepetten kaldır`}
                title="Sepetten kaldır"
                className="w-8 sm:w-9 shrink-0 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:border-[#DC2626] hover:text-white dark:border-[#7F1D1D]/70 dark:bg-[#2A1416] dark:text-[#FCA5A5] dark:hover:bg-[#DC2626] dark:hover:border-[#DC2626] dark:hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={activeStock <= 0}
              onClick={() => onAddToCart(product, selectedVariant, 1)}
              className="flex-1 min-w-0 py-2 px-1.5 sm:px-2.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap btn-outline-accent"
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

          <button
            type="button"
            disabled={!isCompared && compareDisabled}
            onClick={() => onToggleCompare(product.id)}
            aria-label={isCompared ? 'Karşılaştırmadan çıkar' : 'Karşılaştır'}
            aria-pressed={isCompared}
            title={
              isCompared
                ? 'Karşılaştırmadan çıkar'
                : compareDisabled
                  ? `En fazla ${MAX_COMPARE_ITEMS} ürün karşılaştırılabilir`
                  : 'Karşılaştır'
            }
            className={`w-8 sm:w-9 shrink-0 rounded-xl border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isCompared
                ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}

function CatalogListRow({
  product,
  metrics,
  wishlisted,
  cartQtyByVariant,
  isCompared,
  compareDisabled,
  onSelectProduct,
  onToggleWishlist,
  onToggleCompare,
  onAddToCart,
  onRemoveFromCart,
}: CatalogCardProps) {
  const variantOptions = useMemo(() => getProductVariantOptions(product), [product]);
  const [selectedVariant, setSelectedVariant] = useState(
    variantOptions[0]?.label || product.variants[0] || 'Standart',
  );

  useEffect(() => {
    setSelectedVariant(variantOptions[0]?.label || product.variants[0] || 'Standart');
  }, [product, variantOptions]);

  const selectedOption = getVariantOption(product, selectedVariant);
  const activePrice = selectedOption.price;
  const activeStock = selectedOption.stock;
  const activeCompareAt = getVariantCompareAtPrice(product, selectedVariant);
  const inCartQty = cartQtyByVariant.get(`${product.id}::${selectedVariant}`) ?? 0;
  const avgFormatted = (metrics?.avgRating ?? 4.8).toFixed(1).replace('.', ',');
  const reviewCount = metrics?.reviewCount ?? 4;
  const isRizespor = product.category === 'Rizespor';
  const isWomenCraft = isWomenCraftProduct(product);

  if (isRizespor) {
    return (
      <article className="group rizespor-card-unified border rounded-xl flex flex-col sm:flex-row min-w-0">
        {/* Left Seamless Woven Çubuklu Jersey Photo Stage */}
        <div className="p-3 sm:p-3.5 sm:w-[172px] shrink-0 flex items-center justify-center">
          <div className="relative w-full rounded-lg overflow-hidden bg-[#FFFFFF] keep-light rizespor-photo-frame">
            <button
              type="button"
              onClick={() => onSelectProduct(product)}
              className="w-full block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EFAC]"
            >
              <ProductVisual
                imageUrl={product.imageUrl}
                svgVariant={product.svgVariant}
                title={product.title}
                category={product.category}
                size="card"
                className="aspect-square w-full"
              />
            </button>
            {product.badge && (
              <span className="rizespor-badge absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-medium max-w-[calc(100%-1rem)] truncate pointer-events-none">
                {product.badge}
              </span>
            )}
            {isWomenCraft && (
              <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
            )}
          </div>
        </div>

        {/* Unified Rizespor Çubuklu Info & Price Wing */}
        <div className="rizespor-panel-jersey-row flex-1 min-w-0 flex flex-col sm:flex-row gap-4 p-3 sm:p-4 pb-4">
          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/75 mb-1">
                <span className="font-semibold text-white">Rizeden</span>
                <span aria-hidden="true" className="text-white/55">·</span>
                <span className="font-semibold text-[#86EFAC]">{product.category}</span>
                <span aria-hidden="true" className="text-white/55">·</span>
                <span className="inline-flex items-center gap-1">
                  <Star className="w-3 h-3 fill-[#FBBF24] text-[#FBBF24]" />
                  <span className="font-semibold tabular-nums text-white">{avgFormatted}</span>
                  <span className="tabular-nums text-white/75">({reviewCount})</span>
                </span>
                {activeStock > 0 && (
                  <>
                    <span aria-hidden="true" className="text-white/55">·</span>
                    <LiveViewersIndicator product={product} variant="row" tone="rizespor" />
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={() => onSelectProduct(product)}
                className="text-left block cursor-pointer"
              >
                <h2 className="font-display text-base font-semibold text-white transition-colors group-hover:text-[#BBF7D0]">
                  {product.title}
                </h2>
              </button>

              <p className="text-xs text-white/80 leading-relaxed line-clamp-2 mt-1">
                {product.description}
              </p>

              {variantOptions.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                  {variantOptions.slice(0, 4).map((opt) => {
                    const active = selectedVariant === opt.label;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setSelectedVariant(opt.label)}
                        aria-pressed={active}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                          opt.stock <= 0 ? 'opacity-55' : ''
                        } ${
                          active
                            ? 'border-[#86EFAC] bg-[#00944E]/55 text-white font-semibold'
                            : 'border-white/25 bg-white/10 text-white/90 hover:border-white/55 hover:bg-white/20'
                        }`}
                      >
                        <span>{opt.label}</span>
                        <span className="font-mono text-[10px] tabular-nums text-white/80">
                          {formatTRY(opt.price)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/80 min-w-0">
              <span className="font-mono tabular-nums truncate max-w-full">{product.dimensions}</span>
              <span aria-hidden="true" className="text-white/45">·</span>
              {renderDeliverySignal(product, metrics, true)}
            </div>
          </div>

          <div className="sm:w-[216px] shrink-0 min-w-0 flex flex-col items-stretch sm:items-end justify-between sm:justify-center gap-2 sm:border-l sm:pl-4 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-white/20">
            <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 sm:text-right">
              <div className="flex items-baseline gap-1.5">
                <p className="font-mono text-lg font-bold tabular-nums text-white">
                  {formatTRY(activePrice)}
                </p>
                {activeCompareAt && activeCompareAt > activePrice && (
                  <span className="font-mono text-xs text-white/55 line-through tabular-nums">
                    {formatTRY(activeCompareAt)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/75 truncate max-w-[160px]">{selectedVariant}</p>
            </div>

            <div className="w-full space-y-1.5">
              {inCartQty > 0 && activeStock > 0 ? (
                <div className="flex items-stretch gap-1.5 w-full">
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
                  className="w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap rizespor-btn-jersey"
                >
                  {activeStock <= 0 ? (
                    <span>Tükendi</span>
                  ) : (
                    <>
                      <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                      <span>Sepete Ekle</span>
                    </>
                  )}
                </button>
              )}

              <div className="flex items-center justify-end gap-1.5 w-full">
                <button
                  type="button"
                  disabled={!isCompared && compareDisabled}
                  onClick={() => onToggleCompare(product.id)}
                  aria-label={isCompared ? 'Karşılaştırmadan çıkar' : 'Karşılaştır'}
                  aria-pressed={isCompared}
                  title={
                    isCompared
                      ? 'Karşılaştırmadan çıkar'
                      : compareDisabled
                        ? `En fazla ${MAX_COMPARE_ITEMS} ürün karşılaştırılabilir`
                        : 'Karşılaştır'
                  }
                  className={`flex-1 h-8 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                    isCompared
                      ? 'border-[#86EFAC] bg-[#00944E]/55 text-white'
                      : 'border-white/30 bg-white/12 text-white/90 hover:border-[#86EFAC]/75 hover:bg-white/22 hover:text-white'
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Karşılaştır</span>
                </button>

                <button
                  type="button"
                  onClick={() => onToggleWishlist(product.id)}
                  aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                  aria-pressed={wishlisted}
                  title={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                  className={`w-9 h-8 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                    wishlisted
                      ? 'border-[#86EFAC] bg-[#00944E]/55 text-[#86EFAC]'
                      : 'border-white/30 bg-white/12 text-white/90 hover:border-[#86EFAC]/75 hover:bg-white/22 hover:text-white'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="group border rounded-xl flex flex-col sm:flex-row gap-4 transition-[border-color,box-shadow] duration-200 min-w-0 overflow-hidden bg-[#FFFFFF] border-[#E2E8F0] p-3 sm:p-4 hover:border-[#EA580C]/55 hover:shadow-[0_6px_18px_-10px_rgba(15,23,42,0.16)]">
      <div className="relative w-full sm:w-[148px] shrink-0 rounded-lg overflow-hidden bg-[#F8FAFC] ring-1 ring-inset ring-transparent transition-shadow duration-200 group-hover:ring-[#EA580C]/20">
        <button
          type="button"
          onClick={() => onSelectProduct(product)}
          className="w-full block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
        >
          <ProductVisual
            imageUrl={product.imageUrl}
            svgVariant={product.svgVariant}
            title={product.title}
            category={product.category}
            size="card"
            className="aspect-square w-full"
          />
        </button>
        {product.badge && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/82 text-[#FFFFFF] text-[10px] font-medium max-w-[calc(100%-1rem)] truncate pointer-events-none">
            {product.badge}
          </span>
        )}
        {isWomenCraft && (
          <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
        )}
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-between gap-2.5">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] mb-1">
            <span className="font-semibold text-[#0F172A]">Rizeden</span>
            <span aria-hidden="true">·</span>
            <span>{product.category}</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1">
              <Star className="w-3 h-3 fill-[#EA580C] text-[#EA580C]" />
              <span className="font-semibold tabular-nums text-[#0F172A]">{avgFormatted}</span>
              <span className="tabular-nums">({reviewCount})</span>
            </span>
            {activeStock > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <LiveViewersIndicator product={product} variant="row" tone="default" />
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => onSelectProduct(product)}
            className="text-left block cursor-pointer"
          >
            <h2 className="font-display text-base font-semibold text-[#0F172A] transition-colors group-hover:text-[#EA580C]">
              {product.title}
            </h2>
          </button>

          <p className="text-xs text-[#475569] leading-relaxed line-clamp-2 mt-1">
            {product.description}
          </p>

          {variantOptions.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              {variantOptions.slice(0, 4).map((opt) => {
                const active = selectedVariant === opt.label;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setSelectedVariant(opt.label)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                      opt.stock <= 0 ? 'opacity-55' : ''
                    } ${
                      active
                        ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] font-semibold'
                        : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#334155] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'text-[#C2410C]' : 'text-[#64748B]'
                      }`}
                    >
                      {formatTRY(opt.price)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#475569] min-w-0">
          <span className="font-mono tabular-nums truncate max-w-full">{product.dimensions}</span>
          <span aria-hidden="true">·</span>
          {renderDeliverySignal(product, metrics)}
        </div>
      </div>

      <div className="sm:w-[216px] shrink-0 min-w-0 flex flex-col items-stretch sm:items-end justify-between sm:justify-center gap-2 sm:border-l sm:pl-4 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-[#E2E8F0]">
        <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-2 sm:text-right">
          <div className="flex items-baseline gap-1.5">
            <p className="font-mono text-lg font-bold tabular-nums text-[#0F172A]">
              {formatTRY(activePrice)}
            </p>
            {activeCompareAt && activeCompareAt > activePrice && (
              <span className="font-mono text-xs text-[#94A3B8] line-through tabular-nums">
                {formatTRY(activeCompareAt)}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#64748B] truncate max-w-[160px]">{selectedVariant}</p>
        </div>

        <div className="w-full space-y-1.5">
          {inCartQty > 0 && activeStock > 0 ? (
            <div className="flex items-stretch gap-1.5 w-full">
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
              className="w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap btn-outline-accent"
            >
              {activeStock <= 0 ? (
                <span>Tükendi</span>
              ) : (
                <>
                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                  <span>Sepete Ekle</span>
                </>
              )}
            </button>
          )}

          <div className="flex items-center justify-end gap-1.5 w-full">
            <button
              type="button"
              disabled={!isCompared && compareDisabled}
              onClick={() => onToggleCompare(product.id)}
              aria-label={isCompared ? 'Karşılaştırmadan çıkar' : 'Karşılaştır'}
              aria-pressed={isCompared}
              title={
                isCompared
                  ? 'Karşılaştırmadan çıkar'
                  : compareDisabled
                    ? `En fazla ${MAX_COMPARE_ITEMS} ürün karşılaştırılabilir`
                    : 'Karşılaştır'
              }
              className={`flex-1 h-8 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                isCompared
                  ? 'border-[#EA580C] text-[#EA580C] bg-[#FFF7ED]'
                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Karşılaştır</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleWishlist(product.id)}
              aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              aria-pressed={wishlisted}
              title={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
              className={`w-9 h-8 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                wishlisted
                  ? 'border-[#EA580C] text-[#EA580C] bg-[#FFF7ED]'
                  : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

export function CatalogView({
  products,
  categories,
  cart = [],
  selectedCategory,
  onCategoryChange,
  wishlistIds,
  onToggleWishlist,
  onAddToCart,
  onRemoveFromCart,
  onSelectProduct,
  searchQuery: controlledSearchQuery,
  onSearchQueryChange,
}: CatalogViewProps) {
  const [internalSearchQuery, setInternalSearchQuery] = useState(controlledSearchQuery ?? '');
  const searchQuery =
    controlledSearchQuery !== undefined ? controlledSearchQuery : internalSearchQuery;
  const setSearchQuery = (next: string) => {
    if (onSearchQueryChange) {
      onSearchQueryChange(next);
    } else {
      setInternalSearchQuery(next);
    }
  };
  const [sortMode, setSortMode] = useState<SmartSortMode>('smart');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [appliedMin, setAppliedMin] = useState<number | null>(null);
  const [appliedMax, setAppliedMax] = useState<number | null>(null);
  const [minRating, setMinRating] = useState<number | null>(null);

  const [inStockOnly, setInStockOnly] = useState(false);
  const [freeShippingOnly, setFreeShippingOnly] = useState(false);
  const [geoIndicatedOnly, setGeoIndicatedOnly] = useState(false);
  const [freshOnly, setFreshOnly] = useState(false);
  const [wishlistOnly, setWishlistOnly] = useState(false);

  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareModalOpen, setCompareModalOpen] = useState(false);

  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<'filters' | 'sort' | null>(null);
  const toolbarMenusRef = useRef<HTMLDivElement>(null);
  const [openSections, setOpenSections] = useState({
    category: true,
    price: true,
    rating: true,
    availability: true,
  });

  useEffect(() => {
    if (!openDropdown) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (toolbarMenusRef.current && !toolbarMenusRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDropdown(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openDropdown]);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.productId, (map.get(item.productId) ?? 0) + item.quantity);
    }
    return map;
  }, [cart]);

  const cartQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      const key = `${item.productId}::${item.variant}`;
      map.set(key, (map.get(key) ?? 0) + item.quantity);
    }
    return map;
  }, [cart]);

  const metricsMap = useMemo(
    () => buildProductMetricsMap(activeProducts, [], wishlistIds),
    [activeProducts, wishlistIds],
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { Tümü: activeProducts.length };
    for (const p of activeProducts) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    const list = activeProducts.filter((product) => {
      const m = metricsMap.get(product.id);
      const priceRange = getProductPriceRange(product);
      if (selectedCategory !== 'Tümü' && product.category !== selectedCategory) return false;
      if (appliedMin !== null && priceRange.max < appliedMin) return false;
      if (appliedMax !== null && priceRange.min > appliedMax) return false;
      if (minRating !== null && (m?.avgRating ?? 0) < minRating) return false;
      if (inStockOnly && product.stock <= 0 && !getProductVariantOptions(product).some((o) => o.stock > 0)) return false;
      if (freeShippingOnly && !m?.isFreeShipping) return false;
      if (geoIndicatedOnly && !m?.isGeoIndicated) return false;
      if (freshOnly && !m?.isFreshOrColdChain) return false;
      if (wishlistOnly && !wishlistIds.has(product.id)) return false;
      if (q) {
        const haystack =
          `${product.title} ${product.category} ${product.description} ${product.material} ${product.badge} ${product.sku}`.toLocaleLowerCase(
            'tr-TR',
          );
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return sortProductsSmartly(
      list,
      sortMode,
      metricsMap,
      selectedCategory === 'Tümü' && sortMode === 'smart' && !q,
    );
  }, [
    activeProducts,
    metricsMap,
    selectedCategory,
    appliedMin,
    appliedMax,
    minRating,
    inStockOnly,
    freeShippingOnly,
    geoIndicatedOnly,
    freshOnly,
    wishlistOnly,
    wishlistIds,
    searchQuery,
    sortMode,
  ]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, visibleCount),
    [filteredProducts, visibleCount],
  );

  const comparedProducts = useMemo(
    () =>
      compareIds
        .map((id) => activeProducts.find((p) => p.id === id))
        .filter((p): p is Product => Boolean(p)),
    [compareIds, activeProducts],
  );

  // Reset visible pagination on filter or sort changes
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
  }, [
    selectedCategory,
    sortMode,
    appliedMin,
    appliedMax,
    minRating,
    inStockOnly,
    freeShippingOnly,
    geoIndicatedOnly,
    freshOnly,
    wishlistOnly,
    searchQuery,
  ]);

  // Close comparison modal with Escape
  useEffect(() => {
    if (!compareModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCompareModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [compareModalOpen]);

  const quickFilterCount =
    (inStockOnly ? 1 : 0) +
    (freeShippingOnly ? 1 : 0) +
    (minRating === 4.8 ? 1 : 0) +
    (geoIndicatedOnly ? 1 : 0) +
    (freshOnly ? 1 : 0) +
    (wishlistOnly ? 1 : 0);

  const activeFilterCount =
    (selectedCategory !== 'Tümü' ? 1 : 0) +
    (appliedMin !== null || appliedMax !== null ? 1 : 0) +
    (minRating !== null ? 1 : 0) +
    (inStockOnly ? 1 : 0) +
    (freeShippingOnly ? 1 : 0) +
    (geoIndicatedOnly ? 1 : 0) +
    (freshOnly ? 1 : 0) +
    (wishlistOnly ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const activeSortOption =
    SMART_SORT_OPTIONS.find((opt) => opt.id === sortMode) ?? SMART_SORT_OPTIONS[0];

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
    setMinRating(null);
    setInStockOnly(false);
    setFreeShippingOnly(false);
    setGeoIndicatedOnly(false);
    setFreshOnly(false);
    setWishlistOnly(false);
    setSortMode('smart');
  }

  function toggleSection(key: keyof typeof openSections) {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleToggleCompare(productId: string) {
    setCompareIds((prev) => {
      if (prev.includes(productId)) {
        return prev.filter((id) => id !== productId);
      }
      if (prev.length >= MAX_COMPARE_ITEMS) return prev;
      return [...prev, productId];
    });
  }

  const remainingCount = Math.max(0, filteredProducts.length - visibleProducts.length);
  const shownPct =
    filteredProducts.length > 0
      ? Math.min(100, Math.round((visibleProducts.length / filteredProducts.length) * 100))
      : 0;

  const isRizesporCatalog =
    selectedCategory === 'Rizespor' ||
    (filteredProducts.length > 0 && filteredProducts.every((p) => p.category === 'Rizespor'));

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
            {(['Tümü', ...categories.map((c) => c.name)] as const).map((category) => {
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
                        ? category === 'Rizespor' || isRizesporCatalog
                          ? 'bg-[#00703C]/12 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC] font-semibold'
                          : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                        : 'text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                    }`}
                  >
                    <span className="truncate">{category}</span>
                    <span
                      className={`text-[11px] tabular-nums shrink-0 ${
                        isActive
                          ? category === 'Rizespor' || isRizesporCatalog
                            ? 'text-[#006635] dark:text-[#86EFAC]'
                            : 'text-[#EA580C]'
                          : 'text-[#64748B]'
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
                className={`w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none ${
                  isRizesporCatalog ? 'focus:border-[#00703C]' : 'focus:border-[#EA580C]'
                }`}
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
                className={`w-full min-w-0 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none ${
                  isRizesporCatalog ? 'focus:border-[#00703C]' : 'focus:border-[#EA580C]'
                }`}
              />
              <button
                type="button"
                onClick={() => {
                  applyPriceFilter();
                  setMobileFilterOpen(false);
                }}
                aria-label="Fiyat filtresini uygula"
                className={`px-2.5 py-1.5 rounded-lg text-[#FFFFFF] text-[11px] font-semibold cursor-pointer shrink-0 transition-colors ${
                  isRizesporCatalog
                    ? 'bg-[#00703C] hover:bg-[#004B9B]'
                    : 'bg-[#EA580C] hover:bg-[#C2410C]'
                }`}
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
                        ? isRizesporCatalog
                          ? 'bg-[#00703C]/12 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC] font-semibold'
                          : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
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

      {/* Hepsiburada-Style Customer Rating Filter */}
      <div className="py-3.5 px-4">
        <button
          type="button"
          onClick={() => toggleSection('rating')}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
        >
          <span>Değerlendirme Puanı</span>
          {openSections.rating ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" />
          )}
        </button>

        {openSections.rating && (
          <div className="mt-2.5 space-y-1">
            {RATING_THRESHOLDS.map((item) => {
              const active = minRating === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    setMinRating(active ? null : item.value);
                    setMobileFilterOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md text-left transition-colors cursor-pointer ${
                    active
                      ? isRizesporCatalog
                        ? 'bg-[#00703C]/12 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC] font-semibold'
                        : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                      : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Star
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isRizesporCatalog
                          ? 'fill-[#00703C] text-[#00703C] dark:fill-[#4ADE80] dark:text-[#4ADE80]'
                          : 'fill-[#EA580C] text-[#EA580C]'
                      }`}
                    />
                    <span className="tabular-nums">{item.label}</span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Availability, Shipping & Freshness */}
      <div className="py-3.5 px-4">
        <button
          type="button"
          onClick={() => toggleSection('availability')}
          className="w-full flex items-center justify-between text-xs font-semibold text-[#0F172A] cursor-pointer"
        >
          <span>Kargo, Tazelik ve Stok</span>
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
                className={`w-4 h-4 rounded cursor-pointer ${
                  isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                }`}
              />
              <span>Sadece stokta olanlar</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#334155] hover:text-[#0F172A]">
              <input
                type="checkbox"
                checked={freeShippingOnly}
                onChange={(e) => setFreeShippingOnly(e.target.checked)}
                className={`w-4 h-4 rounded cursor-pointer ${
                  isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                }`}
              />
              <span>Kargo bedava ({formatTRY(FREE_SHIPPING_THRESHOLD)}+)</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#334155] hover:text-[#0F172A]">
              <input
                type="checkbox"
                checked={geoIndicatedOnly}
                onChange={(e) => setGeoIndicatedOnly(e.target.checked)}
                className={`w-4 h-4 rounded cursor-pointer ${
                  isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                }`}
              />
              <span>Coğrafi işaret & el işçiliği</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-[#334155] hover:text-[#0F172A]">
              <input
                type="checkbox"
                checked={freshOnly}
                onChange={(e) => setFreshOnly(e.target.checked)}
                className={`w-4 h-4 rounded cursor-pointer ${
                  isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                }`}
              />
              <span>Taze & soğuk zincir</span>
            </label>
          </div>
        )}
      </div>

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
    <div
      className={`max-w-[1280px] mx-auto px-4 md:px-10 pt-3.5 md:pt-4 space-y-5 ${
        comparedProducts.length > 0 ? 'pb-24 md:pb-24' : 'pb-6 md:pb-8'
      }`}
    >
      {/* Category Heading */}
      {isRizesporCatalog ? (
        <div className="rizespor-jersey-surface border rounded-xl">
          <div className="rizespor-jersey-veil px-4 py-3 sm:px-5 sm:py-3.5">
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-display text-lg sm:text-xl font-semibold leading-tight tracking-tight text-white truncate">
                {selectedCategory === 'Tümü' ? 'Rizespor Ürünleri' : selectedCategory}
              </h1>
              <span className="text-xs font-medium text-white/90 tabular-nums whitespace-nowrap shrink-0">
                <strong className="font-semibold text-[#86EFAC]">{filteredProducts.length}</strong>{' '}
                ürün
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-[#E2E8F0]">
          <h1 className="font-display text-lg sm:text-xl font-semibold leading-tight tracking-tight text-[#0F172A] truncate">
            {selectedCategory === 'Tümü' ? 'Tüm Rize Ürünleri' : selectedCategory}
          </h1>
          <span className="text-xs font-medium text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
            <strong className="font-semibold text-[#0F172A]">{filteredProducts.length}</strong> ürün
          </span>
        </div>
      )}

      {/* Main Hepsiburada-Style 2-Column Listing Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-5 items-start">
        {/* Left Filter Sidebar (Desktop) */}
        <aside
          aria-label="Ürün filtreleri"
          className={`hidden lg:block sticky top-[84px] rounded-xl border bg-[#FFFFFF] overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
            isRizesporCatalog
              ? 'border-[#00703C]/30 dark:border-[#34D399]/25'
              : 'border-[#E2E8F0]'
          }`}
        >
          <div
            className={`px-4 py-3 border-b flex items-center justify-between ${
              isRizesporCatalog
                ? 'rizespor-jersey-surface border-white/15'
                : 'bg-[#F8FAFC] border-[#E2E8F0]'
            }`}
          >
            <span
              className={`relative z-10 text-xs font-semibold inline-flex items-center gap-1.5 ${
                isRizesporCatalog ? 'text-white drop-shadow-xs' : 'text-[#0F172A]'
              }`}
            >
              <SlidersHorizontal
                className={`w-3.5 h-3.5 ${
                  isRizesporCatalog ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                }`}
              />
              <span>Filtrele</span>
            </span>
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className={`relative z-10 text-[11px] font-medium hover:underline cursor-pointer ${
                  isRizesporCatalog ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                }`}
              >
                Temizle
              </button>
            )}
          </div>
          {filterSidebarContent}
        </aside>

        {/* Right Products Area */}
        <div className="min-w-0 space-y-4">
          {/* Streamlined Single-Bar Search, Filter Dropdown, Sort Dropdown & View Switcher */}
          <div
            className={`rounded-xl border bg-[#FFFFFF] shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
              isRizesporCatalog
                ? 'border-[#00703C]/30 dark:border-[#34D399]/25'
                : 'border-[#E2E8F0]'
            }`}
          >
            <div className="p-2.5 sm:px-3.5 sm:py-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
              {/* Search */}
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isRizesporCatalog ? 'Rizespor ürünü ara...' : 'Ürün veya lezzet ara...'}
                  className={`w-full h-9 pl-9 pr-8 rounded-lg text-xs sm:text-sm bg-[#F8FAFC] border border-transparent text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] transition-colors ${
                    isRizesporCatalog ? 'focus:border-[#00703C]' : 'focus:border-[#EA580C]'
                  }`}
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

              {/* Compact Controls & Dropdown Menus */}
              <div ref={toolbarMenusRef} className="flex items-center gap-2 shrink-0">
                {/* Mobile sidebar drawer trigger */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenDropdown(null);
                    setMobileFilterOpen(true);
                  }}
                  className="lg:hidden h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Filtreler</span>
                  {activeFilterCount > 0 && (
                    <span
                      className={`font-semibold tabular-nums ${
                        isRizesporCatalog ? 'text-[#00703C] dark:text-[#86EFAC]' : 'text-[#EA580C]'
                      }`}
                    >
                      ({activeFilterCount})
                    </span>
                  )}
                </button>

                {/* Quick Filters Dropdown (Desktop) */}
                <div className="relative hidden lg:block">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={openDropdown === 'filters'}
                    onClick={() =>
                      setOpenDropdown((prev) => (prev === 'filters' ? null : 'filters'))
                    }
                    className={`h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      quickFilterCount > 0 || openDropdown === 'filters'
                        ? isRizesporCatalog
                          ? 'border-[#00703C]/50 bg-[#00703C]/10 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC]'
                          : 'border-[#EA580C]/50 bg-[#FFF7ED] text-[#EA580C]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Özellikler</span>
                    {quickFilterCount > 0 && (
                      <span className="tabular-nums font-semibold">({quickFilterCount})</span>
                    )}
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        openDropdown === 'filters' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openDropdown === 'filters' && (
                    <div
                      role="menu"
                      aria-label="Hızlı ürün filtreleri"
                      className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_12px_28px_-8px_rgba(15,23,42,0.16)] z-30 py-1.5"
                    >
                      <div className="px-3 py-1.5 flex items-center justify-between border-b border-[#E2E8F0]">
                        <span className="text-[11px] font-semibold text-[#64748B]">
                          Hızlı Filtreler
                        </span>
                        {quickFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setInStockOnly(false);
                              setFreeShippingOnly(false);
                              if (minRating === 4.8) setMinRating(null);
                              setGeoIndicatedOnly(false);
                              setFreshOnly(false);
                              setWishlistOnly(false);
                            }}
                            className={`text-[11px] font-medium hover:underline cursor-pointer ${
                              isRizesporCatalog
                                ? 'text-[#00703C] dark:text-[#86EFAC]'
                                : 'text-[#EA580C]'
                            }`}
                          >
                            Sıfırla
                          </button>
                        )}
                      </div>

                      <div className="p-1.5 space-y-0.5 text-xs">
                        <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inStockOnly}
                            onChange={(e) => setInStockOnly(e.target.checked)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer ${
                              isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                            }`}
                          />
                          <span>Sadece stokta olanlar</span>
                        </label>

                        <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={freeShippingOnly}
                            onChange={(e) => setFreeShippingOnly(e.target.checked)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer ${
                              isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                            }`}
                          />
                          <span>Kargo bedava</span>
                        </label>

                        <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={minRating === 4.8}
                            onChange={(e) => setMinRating(e.target.checked ? 4.8 : null)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer ${
                              isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                            }`}
                          />
                          <span className="tabular-nums">4,8 ve üzeri puan</span>
                        </label>

                        <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={geoIndicatedOnly}
                            onChange={(e) => setGeoIndicatedOnly(e.target.checked)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer ${
                              isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                            }`}
                          />
                          <span>Coğrafi işaretli</span>
                        </label>

                        <label className="flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={freshOnly}
                            onChange={(e) => setFreshOnly(e.target.checked)}
                            className={`w-3.5 h-3.5 rounded cursor-pointer ${
                              isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                            }`}
                          />
                          <span>Taze & soğuk zincir</span>
                        </label>

                        {wishlistIds.size > 0 && (
                          <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] cursor-pointer border-t border-[#E2E8F0] mt-1 pt-2">
                            <span className="inline-flex items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={wishlistOnly}
                                onChange={(e) => setWishlistOnly(e.target.checked)}
                                className={`w-3.5 h-3.5 rounded cursor-pointer ${
                                  isRizesporCatalog ? 'accent-[#00703C]' : 'accent-[#EA580C]'
                                }`}
                              />
                              <span>Favorilerim</span>
                            </span>
                            <span className="text-[11px] text-[#64748B] tabular-nums">
                              {wishlistIds.size}
                            </span>
                          </label>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Sort Dropdown Menu */}
                <div className="relative flex-1 sm:flex-none">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={openDropdown === 'sort'}
                    onClick={() => setOpenDropdown((prev) => (prev === 'sort' ? null : 'sort'))}
                    className={`w-full sm:w-auto h-9 inline-flex items-center justify-between gap-2 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      openDropdown === 'sort' || sortMode !== 'smart'
                        ? isRizesporCatalog
                          ? 'border-[#00703C]/50 bg-[#00703C]/10 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC]'
                          : 'border-[#EA580C]/50 bg-[#FFF7ED] text-[#EA580C]'
                        : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#CBD5E1]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{activeSortOption.shortLabel}</span>
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        openDropdown === 'sort' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {openDropdown === 'sort' && (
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
                              setOpenDropdown(null);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                              active
                                ? isRizesporCatalog
                                  ? 'bg-[#00703C]/12 dark:bg-[#00703C]/25 text-[#006635] dark:text-[#86EFAC] font-semibold'
                                  : 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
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

                {/* Minimal Grid / List View Switcher */}
                <div
                  role="group"
                  aria-label="Görünüm biçimi"
                  className="hidden sm:flex items-center h-9 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Izgara görünümü"
                    aria-pressed={viewMode === 'grid'}
                    className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                      viewMode === 'grid'
                        ? isRizesporCatalog
                          ? 'bg-[#FFFFFF] text-[#00703C] dark:text-[#86EFAC] shadow-xs'
                          : 'bg-[#FFFFFF] text-[#EA580C] shadow-xs'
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
                        ? isRizesporCatalog
                          ? 'bg-[#FFFFFF] text-[#00703C] dark:text-[#86EFAC] shadow-xs'
                          : 'bg-[#FFFFFF] text-[#EA580C] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Quiet Active Filters Bar (renders only when a filter is applied) */}
            {activeFilterCount > 0 && (
              <div className="px-3.5 py-2 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#475569]">
                  {selectedCategory !== 'Tümü' && (
                    <button
                      type="button"
                      onClick={() => onCategoryChange('Tümü')}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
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
                      className={`inline-flex items-center gap-1 tabular-nums transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>
                        {appliedMin !== null ? `₺${appliedMin}` : '₺0'} –{' '}
                        {appliedMax !== null ? `₺${appliedMax}` : 'Üzeri'}
                      </span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {minRating !== null && (
                    <button
                      type="button"
                      onClick={() => setMinRating(null)}
                      className={`inline-flex items-center gap-1 tabular-nums transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>{minRating.toFixed(1).replace('.', ',')}+ puan</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {inStockOnly && (
                    <button
                      type="button"
                      onClick={() => setInStockOnly(false)}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>Stokta</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {freeShippingOnly && (
                    <button
                      type="button"
                      onClick={() => setFreeShippingOnly(false)}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>Kargo bedava</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {geoIndicatedOnly && (
                    <button
                      type="button"
                      onClick={() => setGeoIndicatedOnly(false)}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>Coğrafi işaret</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {freshOnly && (
                    <button
                      type="button"
                      onClick={() => setFreshOnly(false)}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>Taze & soğuk zincir</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {wishlistOnly && (
                    <button
                      type="button"
                      onClick={() => setWishlistOnly(false)}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>Favorilerim</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {searchQuery.trim() && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${
                        isRizesporCatalog
                          ? 'hover:text-[#00703C] dark:hover:text-[#86EFAC]'
                          : 'hover:text-[#EA580C]'
                      }`}
                    >
                      <span>“{searchQuery.trim()}”</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={clearAllFilters}
                  className={`text-xs font-medium hover:underline cursor-pointer whitespace-nowrap shrink-0 ${
                    isRizesporCatalog
                      ? 'text-[#00703C] dark:text-[#86EFAC]'
                      : 'text-[#EA580C]'
                  }`}
                >
                  Temizle
                </button>
              </div>
            )}
          </div>

          {/* Product Grid / List (Focused Target Area) */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-12 text-center space-y-3">
              <p className="font-display text-lg font-medium text-[#0F172A]">
                Aradığınız kriterlere uygun ürün bulunamadı.
              </p>
              <p className="text-xs sm:text-sm text-[#475569]">
                Fiyat veya puan aralığını genişletebilir, aktif filtreleri temizleyebilirsiniz.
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
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-3.5">
              {visibleProducts.map((product) => (
                <CatalogGridCard
                  key={product.id}
                  product={product}
                  metrics={metricsMap.get(product.id)}
                  wishlisted={wishlistIds.has(product.id)}
                  cartQtyByVariant={cartQtyByVariant}
                  isCompared={compareIds.includes(product.id)}
                  compareDisabled={compareIds.length >= MAX_COMPARE_ITEMS}
                  onSelectProduct={onSelectProduct}
                  onToggleWishlist={onToggleWishlist}
                  onToggleCompare={handleToggleCompare}
                  onAddToCart={onAddToCart}
                  onRemoveFromCart={onRemoveFromCart}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {visibleProducts.map((product) => (
                <CatalogListRow
                  key={product.id}
                  product={product}
                  metrics={metricsMap.get(product.id)}
                  wishlisted={wishlistIds.has(product.id)}
                  cartQtyByVariant={cartQtyByVariant}
                  isCompared={compareIds.includes(product.id)}
                  compareDisabled={compareIds.length >= MAX_COMPARE_ITEMS}
                  onSelectProduct={onSelectProduct}
                  onToggleWishlist={onToggleWishlist}
                  onToggleCompare={handleToggleCompare}
                  onAddToCart={onAddToCart}
                  onRemoveFromCart={onRemoveFromCart}
                />
              ))}
            </div>
          )}

          {/* Hepsiburada-Style Pagination Progress Footer */}
          {filteredProducts.length > INITIAL_VISIBLE_COUNT && (
            <div className="pt-2 flex flex-col items-center gap-3">
              <div className="w-full max-w-xs space-y-1.5 text-center">
                <p className="text-xs text-[#64748B] tabular-nums">
                  <span className="font-semibold text-[#0F172A]">{visibleProducts.length}</span> /{' '}
                  {filteredProducts.length} ürün gösteriliyor
                </p>
                <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isRizesporCatalog
                        ? 'bg-gradient-to-r from-[#00703C] to-[#004B9B]'
                        : 'bg-[#EA580C]'
                    }`}
                    style={{ width: `${shownPct}%` }}
                  />
                </div>
              </div>

              {remainingCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + LOAD_MORE_STEP)}
                  className="btn-secondary px-6 py-2.5 text-xs sm:text-sm font-semibold whitespace-nowrap"
                >
                  Daha Fazla Ürün Göster (+{Math.min(LOAD_MORE_STEP, remainingCount)})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setVisibleCount(INITIAL_VISIBLE_COUNT);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="btn-secondary px-5 py-2 text-xs font-medium whitespace-nowrap"
                >
                  Daha Az Göster
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Compact Sticky Comparison Dock (appears only when user selects products to compare) */}
      {comparedProducts.length > 0 && (
        <div
          role="region"
          aria-label="Ürün karşılaştırma çubuğu"
          className="fixed bottom-3 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-40 max-w-[780px] sm:w-[calc(100%-2rem)] rounded-xl border border-[#CBD5E1] bg-[#FFFFFF]/95 backdrop-blur-md shadow-[0_12px_32px_-8px_rgba(15,23,42,0.28)] px-3.5 py-2.5 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0 overflow-x-auto [scrollbar-width:none]">
            <span className="text-xs font-semibold text-[#0F172A] whitespace-nowrap shrink-0 tabular-nums">
              Karşılaştır ({comparedProducts.length}/{MAX_COMPARE_ITEMS})
            </span>
            <div className="flex items-center gap-1.5">
              {comparedProducts.map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] text-[#0F172A] max-w-[140px] shrink-0"
                >
                  <span className="truncate">{item.title}</span>
                  <button
                    type="button"
                    onClick={() => handleToggleCompare(item.id)}
                    aria-label={`${item.title} karşılaştırmadan çıkar`}
                    className="w-4 h-4 rounded hover:bg-[#E2E8F0] flex items-center justify-center text-[#64748B] hover:text-[#0F172A] cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="text-xs text-[#64748B] hover:text-[#0F172A] cursor-pointer whitespace-nowrap px-1.5"
            >
              Temizle
            </button>
            <button
              type="button"
              disabled={comparedProducts.length < 2}
              onClick={() => setCompareModalOpen(true)}
              className="btn-primary px-3.5 py-2 text-xs whitespace-nowrap inline-flex items-center gap-1.5"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Karşılaştır</span>
            </button>
          </div>
        </div>
      )}

      {/* Side-by-Side Product Comparison Modal */}
      {compareModalOpen && comparedProducts.length >= 2 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="compare-modal-title"
          className="fixed inset-0 z-50 bg-[#0F172A]/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setCompareModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] shrink-0">
              <div>
                <h2
                  id="compare-modal-title"
                  className="font-display text-base sm:text-lg font-semibold text-[#0F172A]"
                >
                  Ürün Karşılaştırma
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5 tabular-nums">
                  Seçili {comparedProducts.length} Rize ürünü yan yana karşılaştırılıyor
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCompareModalOpen(false)}
                aria-label="Karşılaştırma penceresini kapat"
                className="w-9 h-9 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-auto p-5">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-[#E2E8F0]">
                    <th className="py-3 pr-4 w-[140px] text-xs font-semibold text-[#64748B] align-bottom">
                      Özellik
                    </th>
                    {comparedProducts.map((item) => (
                      <th key={item.id} className="py-3 px-3 align-top min-w-[180px]">
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => {
                              setCompareModalOpen(false);
                              onSelectProduct(item);
                            }}
                            className="w-full max-w-[140px] block rounded-lg overflow-hidden border border-[#E2E8F0] cursor-pointer"
                          >
                            <ProductVisual
                              imageUrl={item.imageUrl}
                              svgVariant={item.svgVariant}
                              title={item.title}
                              category={item.category}
                              className="aspect-square w-full"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCompareModalOpen(false);
                              onSelectProduct(item);
                            }}
                            className="text-left block font-display text-sm font-semibold text-[#0F172A] hover:text-[#EA580C] transition-colors cursor-pointer"
                          >
                            {item.title}
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Fiyat</td>
                    {comparedProducts.map((item) => {
                      const range = getProductPriceRange(item);
                      return (
                        <td
                          key={item.id}
                          className="py-3 px-3 font-mono font-bold text-base tabular-nums text-[#0F172A]"
                        >
                          {range.hasRange
                            ? `${formatTRY(range.min)} – ${formatTRY(range.max)}`
                            : formatTRY(range.min)}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Müşteri Puanı</td>
                    {comparedProducts.map((item) => {
                      const m = metricsMap.get(item.id);
                      return (
                        <td key={item.id} className="py-3 px-3">
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Star className="w-3.5 h-3.5 fill-[#EA580C] text-[#EA580C]" />
                            <strong className="font-semibold text-[#0F172A]">
                              {(m?.avgRating ?? 4.8).toFixed(1).replace('.', ',')}
                            </strong>
                            <span className="text-xs text-[#64748B]">({m?.reviewCount ?? 4})</span>
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Kategori</td>
                    {comparedProducts.map((item) => (
                      <td key={item.id} className="py-3 px-3 text-[#334155]">
                        {item.category}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Gramaj / Ölçü</td>
                    {comparedProducts.map((item) => (
                      <td key={item.id} className="py-3 px-3 font-mono tabular-nums text-[#334155]">
                        {item.dimensions}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">İçerik / Malzeme</td>
                    {comparedProducts.map((item) => (
                      <td key={item.id} className="py-3 px-3 text-[#334155]">
                        {item.material}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Seçenekler & Fiyatlar</td>
                    {comparedProducts.map((item) => {
                      const opts = getProductVariantOptions(item);
                      return (
                        <td key={item.id} className="py-3 px-3 text-[#334155]">
                          <div className="space-y-1">
                            {opts.map((opt) => (
                              <div key={opt.label} className="flex items-center justify-between gap-2 text-xs">
                                <span>{opt.label}</span>
                                <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                                  {formatTRY(opt.price)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">Kargo & Teslimat</td>
                    {comparedProducts.map((item) => (
                      <td key={item.id} className="py-3 px-3">
                        {renderDeliverySignal(item, metricsMap.get(item.id))}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 text-xs font-medium text-[#64748B]">İşlem</td>
                    {comparedProducts.map((item) => {
                      const inCartQty = cartQtyByProductId.get(item.id) ?? 0;
                      const primaryVariant = item.variants[0] || 'Standart';
                      return (
                        <td key={item.id} className="py-3 px-3">
                          {inCartQty > 0 && item.stock > 0 ? (
                            <div className="flex items-stretch gap-1.5">
                              <button
                                type="button"
                                onClick={() => onAddToCart(item, primaryVariant, 1)}
                                className="flex-1 min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1 whitespace-nowrap btn-primary"
                              >
                                <Check className="w-3.5 h-3.5 shrink-0" />
                                <span className="tabular-nums truncate">
                                  Sepette ({inCartQty}) · +1
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onRemoveFromCart(item)}
                                aria-label={`${item.title} ürününü sepetten kaldır`}
                                title="Sepetten kaldır"
                                className="w-9 shrink-0 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:border-[#DC2626] hover:text-white dark:border-[#7F1D1D]/70 dark:bg-[#2A1416] dark:text-[#FCA5A5] dark:hover:bg-[#DC2626] dark:hover:border-[#DC2626] dark:hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={item.stock <= 0}
                              onClick={() => onAddToCart(item, primaryVariant, 1)}
                              className="btn-outline-accent w-full py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              {item.stock <= 0 ? (
                                <span>Tükendi</span>
                              ) : (
                                <>
                                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                                  <span>Sepete Ekle</span>
                                </>
                              )}
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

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
            <div
              className={`sticky top-0 z-10 px-4 py-3.5 border-b flex items-center justify-between ${
                isRizesporCatalog
                  ? 'rizespor-jersey-surface border-white/15'
                  : 'bg-[#FFFFFF] border-[#E2E8F0]'
              }`}
            >
              <span
                className={`relative z-10 text-sm font-semibold inline-flex items-center gap-2 ${
                  isRizesporCatalog ? 'text-white' : 'text-[#0F172A]'
                }`}
              >
                <SlidersHorizontal
                  className={`w-4 h-4 ${isRizesporCatalog ? 'text-[#86EFAC]' : 'text-[#EA580C]'}`}
                />
                <span>Filtrele</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                aria-label="Filtreleri kapat"
                className={`relative z-10 w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${
                  isRizesporCatalog
                    ? 'border-white/30 bg-white/12 text-white hover:bg-white/22'
                    : 'border-[#E2E8F0] text-[#0F172A]'
                }`}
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
