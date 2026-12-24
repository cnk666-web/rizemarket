import { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Loader2,
  PackageCheck,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Store,
  Truck,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { formatTRY } from '../lib/firebase';
import { getProductGallery } from '../lib/productGallery';
import { getDemoReviewsForProduct, loadUserReviews } from '../lib/accountData';
import { ProductReviewsTab } from './ProductReviewsTab';
import { ProductVisual } from './ProductVisual';

interface ProductDetailViewProps {
  product: Product;
  allProducts: Product[];
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onBuyNow: (product: Product, variant: string, quantity: number) => void;
  onSelectProduct: (product: Product) => void;
  onSelectCategory: (category: ProductCategory) => void;
  onBackToStore: () => void;
  onNotify: (message: string) => void;
  currentUserId?: string;
  currentUserName?: string;
}

interface PairingAdviceResult {
  placementAdvice: string;
  lightingOrCareTip: string;
  pairingSuggestions: string[];
}

type InfoTab = 'description' | 'specs' | 'care' | 'shipping' | 'reviews' | 'ai';

interface CategoryGuide {
  originNote: string;
  storageTitle: string;
  storageText: string;
  serveTitle: string;
  serveText: string;
  shelfLifeTitle: string;
  shelfLifeText: string;
  packagingType: string;
  assuranceTitle: string;
  assuranceText: string;
  quickPrompts: string[];
}

const CATEGORY_GUIDES: Record<ProductCategory, CategoryGuide> = {
  'Bal & Kahvaltılık': {
    originNote: 'İkizdere, Anzer ve Kaçkar yüksek yaylalarından mevsimlik hasat.',
    storageTitle: 'Muhafaza Koşulu',
    storageText:
      'Doğrudan güneş ışığı almayan serin ve kuru ortamda (18–22°C) ağzı sıkıca kapalı olarak saklayınız.',
    serveTitle: 'Sunum Önerisi',
    serveText:
      'Ham balın doğal yapısını korumak için metal yerine şimşir veya tahta kaşıkla servis edilmesi önerilir.',
    shelfLifeTitle: 'Doğallık ve Kristalleşme',
    shelfLifeText:
      'Katkısız ham bal zamanla soğukta kristalleşebilir; kavanozu 40°C geçmeyen ılık suda bekleterek eski kıvamına döndürebilirsiniz.',
    packagingType: 'Köpük destekli darbe korumalı cam kavanoz kutusu',
    assuranceTitle: 'Darbe Korumalı Kargo',
    assuranceText: 'Cam kavanozlar özel koruyucu kılıf ve sert kutuda güvenle gönderilir.',
    quickPrompts: ['Kahvaltı sunumu', 'Bitki çayı ile kullanım', 'Uzun süreli saklama'],
  },
  'Peynir & Tereyağı': {
    originNote: 'Rize ve yüksek yayla köylerinde taze sütten geleneksel yöntemlerle haftalık üretim.',
    storageTitle: 'Soğuk Muhafaza',
    storageText:
      'Teslim alındıktan sonra +2°C ile +4°C arasında buzdolabında, hava almayan ambalajında saklayınız.',
    serveTitle: 'Tüketim ve Pişirme',
    serveText:
      'Kahvaltı öncesi 15 dakika oda sıcaklığında bekletmek aromasını belirginleştirir; mıhlama ve kuymakta düşük ateşte eritiniz.',
    shelfLifeTitle: 'Tazelik Güvencesi',
    shelfLifeText:
      'Uzun süreli saklama için tereyağını porsiyonlayarak derin dondurucuda muhafaza edebilirsiniz.',
    packagingType: 'Isı yalıtımlı termal kutu ve buz akülü soğuk zincir',
    assuranceTitle: 'Buz Akülü Soğuk Zincir',
    assuranceText: 'Termal kutu ve buz aküsü ile tazeliğini koruyarak kapınıza ulaşır.',
    quickPrompts: ['Hakiki mıhlama tarifi', 'Kahvaltı tabağı eşleşmesi', 'Dondurucuda saklama'],
  },
  'Rize Çayı': {
    originNote: 'Doğu Karadeniz’in kar altında dinlenmiş verimli çay bahçelerinden seçilmiş yapraklar.',
    storageTitle: 'Aroma Koruma',
    storageText:
      'Nem ve keskin kokulardan uzak, serin ve karanlık yerde ağzı kilitli teneke veya cam kapta muhafaza ediniz.',
    serveTitle: 'İdeal Demleme',
    serveText:
      'Taze kaynamış, 1 dakika dinlendirilmiş yumuşak su ile porselen veya bakır demlikte 15–18 dakika demleyiniz.',
    shelfLifeTitle: 'Hasat Tazeliği',
    shelfLifeText:
      'Çayınızı demlerken karıştırmadan buharın kendi içinde oturmasını beklemek berrak dem rengini ortaya çıkarır.',
    packagingType: 'Işık ve nem geçirmeyen aroma kilitli kutu',
    assuranceTitle: 'İlk Hasat Aroma Kilitli',
    assuranceText: 'Nem ve kokudan koruyan özel paketlerde taptaze ulaştırılır.',
    quickPrompts: ['İdeal demleme tekniği', 'Misafir ikram önerisi', 'Aromasını koruma'],
  },
  'Hediyelik Eşya': {
    originNote: 'Rize’nin coğrafi işaretli dokuma ve el sanatları ustalarının atölyelerinden seçki.',
    storageTitle: 'Bakım Önerisi',
    storageText:
      'Ürünün doğal dokusunu korumak için nemli ve doğrudan güneş gören ortamlardan uzak tutunuz.',
    serveTitle: 'Kullanım ve Hediye',
    serveText:
      'Şık kutusu sayesinde doğrudan hediye olarak sunulmaya uygundur; mutfak ve sofralarda yöresel bir imza oluşturur.',
    shelfLifeTitle: 'Uzun Ömürlü Zanaat',
    shelfLifeText:
      'Bakır ve ahşap ürünlerde bulaşık makinesi yerine ılık suyla elde yıkayıp yumuşak bezle kurulayınız.',
    packagingType: 'Özel korumalı kraft hediye kutusu',
    assuranceTitle: 'Özel Hediye Kutusu',
    assuranceText: 'Özenli hediye kutusunda ve koruyucu ambalajla gönderilir.',
    quickPrompts: ['Hediye notu ve sunum', 'Temizlik ve bakım', 'Sofra düzeni önerisi'],
  },
};

export function ProductDetailView({
  product,
  allProducts,
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
  onBuyNow,
  onSelectProduct,
  onSelectCategory,
  onBackToStore,
  onNotify,
  currentUserId,
  currentUserName,
}: ProductDetailViewProps) {
  const [selectedVariant, setSelectedVariant] = useState(product.variants[0] || 'Standart');
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<InfoTab>('description');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);

  const [note, setNote] = useState('');
  const [advice, setAdvice] = useState<PairingAdviceResult | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const [adviceError, setAdviceError] = useState('');

  const [reviewVersion, setReviewVersion] = useState(0);
  const reviewCount = useMemo(() => {
    const demoCount = getDemoReviewsForProduct(product).length;
    const userCount = loadUserReviews().filter((r) => r.productId === product.id).length;
    return demoCount + userCount;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, reviewVersion]);

  const gallery = useMemo(() => getProductGallery(product), [product]);
  const safeImageIndex = Math.min(activeImageIndex, Math.max(0, gallery.length - 1));
  const currentSlide = gallery[safeImageIndex] || {
    url: product.imageUrl,
    label: product.title,
  };

  useEffect(() => {
    setSelectedVariant(product.variants[0] || 'Standart');
    setQuantity(1);
    setActiveTab('description');
    setActiveImageIndex(0);
    setZoomOpen(false);
    setNote('');
    setAdvice(null);
    setAdviceError('');
  }, [product]);

  useEffect(() => {
    if (!zoomOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomOpen(false);
      if (e.key === 'ArrowLeft' && gallery.length > 1) {
        setActiveImageIndex((idx) => (idx - 1 + gallery.length) % gallery.length);
      }
      if (e.key === 'ArrowRight' && gallery.length > 1) {
        setActiveImageIndex((idx) => (idx + 1) % gallery.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomOpen, gallery.length]);

  const guide = CATEGORY_GUIDES[product.category];
  const isOutOfStock = product.stock <= 0;
  const lineTotal = product.price * quantity;
  const freeShippingDiff = Math.max(0, FREE_SHIPPING_THRESHOLD - lineTotal);

  const relatedProducts = useMemo(() => {
    const others = allProducts.filter((p) => p.active && p.id !== product.id);
    const sameCategory = others.filter((p) => p.category === product.category);
    const complementary = others.filter((p) => p.category !== product.category);
    return [...sameCategory.slice(0, 3), ...complementary.slice(0, 5)].slice(0, 5);
  }, [allProducts, product]);

  async function handleAskAdvice(overrideNote?: string) {
    const queryNote = (overrideNote ?? note).trim();
    if (overrideNote) setNote(overrideNote);
    setAdviceLoading(true);
    setAdviceError('');
    try {
      const response = await fetch('/api/ai/room-advice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product: {
            title: product.title,
            category: product.category,
            material: product.material,
            dimensions: product.dimensions,
          },
          roomContext: queryNote,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Öneri alınamadı.');
      }
      setAdvice(data as PairingAdviceResult);
    } catch (err) {
      setAdviceError(err instanceof Error ? err.message : 'Bağlantı hatası oluştu.');
    } finally {
      setAdviceLoading(false);
    }
  }

  async function handleShare() {
    try {
      if (navigator.clipboard && window.location?.href) {
        await navigator.clipboard.writeText(`${product.title} — ${window.location.href}`);
        onNotify('Ürün bağlantısı kopyalandı.');
      } else {
        onNotify('Ürün adı: ' + product.title);
      }
    } catch {
      onNotify('Bağlantı kopyalanamadı.');
    }
  }

  return (
    <div className="max-w-[1040px] mx-auto px-4 md:px-6 pt-3.5 pb-6 md:pt-4 md:pb-8 space-y-5 md:space-y-6">
      {/* Compact Hepsiburada-Style Product Showcase: small gallery left + info stack right */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="grid grid-cols-1 md:grid-cols-[290px_1fr] gap-5 md:gap-6 items-start">
          {/* Left: Compact ~290px Square Gallery + 5-Thumbnail Strip */}
          <div className="w-full max-w-[290px] mx-auto md:mx-0 space-y-2">
            <div className="relative w-full rounded-xl overflow-hidden border border-[#E2E8F0] bg-[#F8FAFC] group">
              <button
                type="button"
                onClick={() => setZoomOpen(true)}
                aria-label="Görseli büyüt"
                className="w-full block cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
              >
                <ProductVisual
                  imageUrl={currentSlide.url}
                  svgVariant={safeImageIndex === 0 ? product.svgVariant : ''}
                  title={currentSlide.label}
                  category={product.category}
                  className="w-full aspect-square"
                />
              </button>

              {product.badge && safeImageIndex === 0 && (
                <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#0F172A]/88 backdrop-blur-sm text-[#FFFFFF] text-[10px] font-medium tracking-wide">
                  {product.badge}
                </span>
              )}

              {gallery.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveImageIndex((idx) => (idx - 1 + gallery.length) % gallery.length)
                    }
                    aria-label="Önceki görsel"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/92 border border-[#E2E8F0] text-[#0F172A] shadow-xs flex items-center justify-center hover:bg-[#FFFFFF] transition-all cursor-pointer active:scale-95"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveImageIndex((idx) => (idx + 1) % gallery.length)}
                    aria-label="Sonraki görsel"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/92 border border-[#E2E8F0] text-[#0F172A] shadow-xs flex items-center justify-center hover:bg-[#FFFFFF] transition-all cursor-pointer active:scale-95"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded bg-[#0F172A]/75 text-[#FFFFFF] text-[10px] font-medium tabular-nums">
                {safeImageIndex + 1}/{gallery.length}
              </span>

              <button
                type="button"
                onClick={() => setZoomOpen(true)}
                aria-label="Görseli tam ekran görüntüle"
                className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFFFFF]/92 border border-[#E2E8F0] text-[10px] font-medium text-[#0F172A] hover:bg-[#FFFFFF] transition-colors cursor-pointer"
              >
                <ZoomIn className="w-3 h-3" />
                <span>Büyüt</span>
              </button>
            </div>

            {/* Compact 5-Thumbnail Strip */}
            <div className="grid grid-cols-5 gap-1.5" aria-label="Ürün görselleri">
              {gallery.map((slide, idx) => {
                const isSelected = idx === safeImageIndex;
                return (
                  <button
                    key={`${slide.url}-${idx}`}
                    type="button"
                    onClick={() => setActiveImageIndex(idx)}
                    aria-label={slide.label}
                    aria-current={isSelected ? 'true' : undefined}
                    className={`aspect-square rounded-md overflow-hidden border bg-[#FFFFFF] transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#1D4ED8] ring-2 ring-[#1D4ED8]/25 opacity-100'
                        : 'border-[#E2E8F0] opacity-75 hover:opacity-100 hover:border-[#94A3B8]'
                    }`}
                  >
                    <ProductVisual
                      imageUrl={slide.url}
                      svgVariant={idx === 0 ? product.svgVariant : ''}
                      title={slide.label}
                      category={product.category}
                      className="w-full h-full"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Title -> Short Description -> Price -> Gramaj/Seçenekler -> Actions */}
          <div className="min-w-0 space-y-3.5">
            {/* Micro meta row */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onBackToStore}
                  className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <span>rizemarket.net</span>
                  <BadgeCheck className="w-3.5 h-3.5" />
                </button>
                <span className="text-[#CBD5E1]">·</span>
                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                  {product.sku}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                    isOutOfStock ? 'text-[#8C2F2F]' : 'text-[#0F172A]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isOutOfStock ? 'bg-[#8C2F2F]' : 'bg-[#1D4ED8]'
                    }`}
                  />
                  {isOutOfStock ? 'Tükendi' : `${product.stock} adet stokta`}
                </span>
                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] text-[11px] font-medium text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1] transition-colors cursor-pointer shrink-0"
                >
                  <Share2 className="w-3 h-3" />
                  <span>Paylaş</span>
                </button>
              </div>
            </div>

            {/* Title & Short Description */}
            <div className="space-y-1.5">
              <h1 className="font-display text-xl sm:text-[22px] font-semibold text-[#0F172A] leading-snug">
                {product.title}
              </h1>
              <p className="text-xs sm:text-sm text-[#475569] leading-relaxed line-clamp-2">
                {product.description}
              </p>
            </div>

            {/* Price */}
            <div className="pt-1 border-t border-[#E2E8F0] flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-2xl sm:text-[28px] font-bold tracking-tight text-[#0F172A] tabular-nums">
                  {formatTRY(product.price)}
                </span>
                <span className="text-[11px] text-[#64748B]">KDV dahil</span>
              </div>
              <span className="text-[11px] font-medium text-[#1D4ED8] inline-flex items-center gap-1">
                <Truck className="w-3.5 h-3.5 shrink-0" />
                {freeShippingDiff === 0
                  ? 'Ücretsiz kargo'
                  : `${formatTRY(FREE_SHIPPING_THRESHOLD)}+ ücretsiz kargo`}
              </span>
            </div>

            {/* Gramaj / Seçenekler directly below price */}
            {product.variants.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs text-[#475569]">
                  Gramaj / Seçenek:{' '}
                  <span className="font-semibold text-[#0F172A]">{selectedVariant}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((variant) => {
                    const active = selectedVariant === variant;
                    return (
                      <button
                        key={variant}
                        type="button"
                        onClick={() => setSelectedVariant(variant)}
                        aria-pressed={active}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 active:scale-[0.98] ${
                          active
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] ring-1 ring-[#1D4ED8]/30 font-semibold'
                            : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] hover:border-[#94A3B8]'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        <span>{variant}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Action Row: Qty + Sepete Ekle + Hemen Al + Favori */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="flex items-center rounded-lg overflow-hidden border border-[#CBD5E1] bg-[#FFFFFF] shrink-0">
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  className="w-9 h-10 text-base text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                  aria-label="Adedi azalt"
                >
                  −
                </button>
                <span className="w-9 text-center text-sm font-mono font-semibold tabular-nums">
                  {quantity}
                </span>
                <button
                  type="button"
                  onClick={() => setQuantity((q) => Math.min(Math.max(1, product.stock), q + 1))}
                  className="w-9 h-10 text-base text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                  aria-label="Adedi artır"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                disabled={isOutOfStock}
                onClick={() => onAddToCart(product, selectedVariant, quantity)}
                className="btn-primary h-10 px-5 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap flex-1 sm:flex-none sm:min-w-[165px]"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>{isOutOfStock ? 'Stokta Yok' : 'Sepete Ekle'}</span>
              </button>

              <button
                type="button"
                disabled={isOutOfStock}
                onClick={() => onBuyNow(product, selectedVariant, quantity)}
                className="btn-dark h-10 px-5 text-xs sm:text-sm font-semibold whitespace-nowrap flex-1 sm:flex-none sm:min-w-[140px]"
              >
                Hemen Satın Al
              </button>

              <button
                type="button"
                onClick={() => onToggleWishlist(product.id)}
                aria-label={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                className={`w-10 h-10 rounded-lg border flex items-center justify-center cursor-pointer transition-all active:scale-95 shrink-0 ${
                  isWishlisted
                    ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#EFF6FF]'
                    : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#475569] hover:border-[#94A3B8] hover:text-[#0F172A]'
                }`}
              >
                <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
              </button>
            </div>

            {/* Compact Seller, Shipping & Assurance Strip */}
            <div className="pt-3 border-t border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 text-[#334155]">
                <Store className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                <span className="truncate">Rize Merkez</span>
              </div>
              <div className="flex items-center gap-1.5 text-[#334155]">
                <Clock className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                <span className="truncate">Aynı Gün Hazırlık</span>
              </div>
              <div className="flex items-center gap-1.5 text-[#334155]">
                {product.category === 'Peynir & Tereyağı' ? (
                  <Snowflake className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                ) : (
                  <PackageCheck className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                )}
                <span className="truncate">
                  {product.category === 'Peynir & Tereyağı' ? 'Soğuk Zincir' : 'Korumalı Kargo'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[#334155]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1D4ED8] shrink-0" />
                <span className="truncate">256-bit SSL</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Classic Marketplace Full-Width Tabbed Details Section */}
      <section
        id="product-details-tabs"
        className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
      >
        <div
          role="tablist"
          aria-label="Ürün bilgileri"
          className="flex overflow-x-auto border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 sm:px-5 pt-2.5 gap-1"
        >
          {(
            [
              { id: 'description', label: 'Ürün Açıklaması' },
              { id: 'specs', label: 'Ürün Özellikleri' },
              { id: 'care', label: 'Saklama & Kullanım' },
              { id: 'shipping', label: 'Kargo & İade' },
              { id: 'reviews', label: `Yorumlar (${reviewCount})` },
              { id: 'ai', label: 'Yapay Zeka Rehberi', icon: true },
            ] as { id: InfoTab; label: string; icon?: boolean }[]
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-4 py-3 text-xs sm:text-sm font-medium whitespace-nowrap border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1D4ED8] text-[#1D4ED8] bg-[#FFFFFF] rounded-t-lg font-semibold'
                    : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.icon && <Sparkles className="w-3.5 h-3.5" />}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-5 sm:p-7">
          {activeTab === 'description' && (
            <div className="max-w-3xl space-y-4">
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A]">
                {product.title}
              </h2>
              <p className="text-sm text-[#334155] leading-relaxed">{product.description}</p>
              <p className="text-sm text-[#475569] leading-relaxed">{guide.originNote}</p>
              <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-1">
                <p className="text-xs font-semibold text-[#0F172A]">Gönderim & Paketleme</p>
                <p className="text-xs text-[#475569] leading-relaxed">
                  {guide.packagingType}. {guide.assuranceText}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'specs' && (
            <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden text-xs sm:text-sm">
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC]">
                <dt className="text-[#475569]">Ürün Kodu (SKU)</dt>
                <dd className="font-mono font-medium text-[#0F172A] tabular-nums">{product.sku}</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Kategori</dt>
                <dd className="font-medium text-[#0F172A] text-right">{product.category}</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#FFFFFF] md:bg-[#F8FAFC]">
                <dt className="text-[#475569]">İçerik / Malzeme</dt>
                <dd className="text-[#0F172A] text-right">{product.material}</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Gramaj / Ölçü</dt>
                <dd className="font-mono text-[#0F172A] tabular-nums text-right">
                  {product.dimensions}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#FFFFFF] md:bg-[#F8FAFC]">
                <dt className="text-[#475569]">Menşei</dt>
                <dd className="text-[#0F172A] text-right">Rize, Türkiye</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Mevcut Seçenekler</dt>
                <dd className="text-[#0F172A] text-right">
                  {product.variants.join(' · ') || 'Standart'}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#FFFFFF] md:bg-[#F8FAFC]">
                <dt className="text-[#475569]">Paketleme Tipi</dt>
                <dd className="text-[#0F172A] text-right">{guide.assuranceTitle}</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Stok Durumu</dt>
                <dd className="text-[#0F172A] text-right tabular-nums">
                  {isOutOfStock ? 'Stokta Yok' : `${product.stock} adet mevcut`}
                </dd>
              </div>
            </dl>
          )}

          {activeTab === 'care' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <p className="text-sm font-semibold text-[#0F172A]">{guide.storageTitle}</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {guide.storageText}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <p className="text-sm font-semibold text-[#0F172A]">{guide.serveTitle}</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {guide.serveText}
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <p className="text-sm font-semibold text-[#0F172A]">{guide.shelfLifeTitle}</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {guide.shelfLifeText}
                </p>
              </div>
            </div>
          )}

          {activeTab === 'shipping' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <Truck className="w-5 h-5 text-[#1D4ED8]" />
                <p className="text-sm font-semibold text-[#0F172A]">Ücretsiz Kargo Fırsatı</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {formatTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri siparişlerde Türkiye’nin dört bir
                  yanına ücretsiz kargo uygulanır.
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <PackageCheck className="w-5 h-5 text-[#1D4ED8]" />
                <p className="text-sm font-semibold text-[#0F172A]">{guide.assuranceTitle}</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {guide.assuranceText} Siparişler Rize’de günlük olarak hazırlanıp kargolanır.
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <ShieldCheck className="w-5 h-5 text-[#1D4ED8]" />
                <p className="text-sm font-semibold text-[#0F172A]">Hasar & Memnuniyet Güvencesi</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  Kargoda yaşanabilecek herhangi bir hasar veya eksik teslimatta koşulsuz değişim
                  veya iade desteği sağlanır.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'reviews' && (
            <ProductReviewsTab
              product={product}
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              onNotify={onNotify}
              onReviewsChanged={() => setReviewVersion((v) => v + 1)}
            />
          )}

          {activeTab === 'ai' && (
            <div className="max-w-2xl space-y-4">
              <div className="space-y-1">
                <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                  Yapay Zeka Sunum ve Saklama Rehberi
                </h2>
                <p className="text-xs sm:text-sm text-[#475569]">
                  {product.title} ürününü nasıl kullanacağınızı yazın veya hazır konulardan birini
                  seçin; size özel tüketim, saklama ve eşleşme önerisi hazırlayalım.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {guide.quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={adviceLoading}
                    onClick={() => handleAskAdvice(prompt)}
                    className="px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-medium text-[#0F172A] hover:border-[#1D4ED8] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAskAdvice();
                    }
                  }}
                  placeholder="Örn: Hafta sonu kalabalık köy kahvaltısı için sunum önerisi..."
                  className="flex-1 px-4 py-2.5 rounded-xl text-sm bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                />
                <button
                  type="button"
                  disabled={adviceLoading}
                  onClick={() => handleAskAdvice()}
                  className="btn-primary px-5 py-2.5 text-sm whitespace-nowrap shrink-0 inline-flex items-center justify-center gap-2"
                >
                  {adviceLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>Öneri Al</span>
                </button>
              </div>

              {adviceError && <p className="text-xs text-[#8C2F2F]">{adviceError}</p>}

              {advice && (
                <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-5 space-y-3 text-sm leading-relaxed">
                  <div>
                    <p className="text-xs font-semibold text-[#1D4ED8] mb-1">Sunum & Kullanım</p>
                    <p className="text-[#0F172A]">{advice.placementAdvice}</p>
                  </div>
                  <div className="pt-2 border-t border-[#E2E8F0]">
                    <p className="text-xs font-semibold text-[#1D4ED8] mb-1">Saklama & Bakım</p>
                    <p className="text-[#334155]">{advice.lightingOrCareTip}</p>
                  </div>
                  {advice.pairingSuggestions?.length > 0 && (
                    <div className="pt-2 border-t border-[#E2E8F0]">
                      <p className="text-xs font-semibold text-[#0F172A] mb-1">
                        Yakışan Eşleşmeler
                      </p>
                      <p className="text-[#1D4ED8] font-medium text-xs sm:text-sm">
                        {advice.pairingSuggestions.join(' · ')}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Related / Complementary Products (5-column marketplace shelf) */}
      {relatedProducts.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0F172A]">
                Bu Ürünle İyi Gider
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                Benzer ve Rize sofrasını tamamlayan diğer yöresel ürünler
              </p>
            </div>
            <button
              type="button"
              onClick={onBackToStore}
              className="text-xs font-medium text-[#1D4ED8] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Tüm Ürünler →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {relatedProducts.map((item) => (
              <article
                key={item.id}
                className="group bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-2.5 flex flex-col justify-between transition-all duration-200 hover:border-[#CBD5E1] hover:-translate-y-0.5 min-w-0"
              >
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelectProduct(item)}
                    className="w-full block rounded-lg overflow-hidden mb-2 cursor-pointer"
                  >
                    <ProductVisual
                      imageUrl={item.imageUrl}
                      svgVariant={item.svgVariant}
                      title={item.title}
                      category={item.category}
                      className="aspect-square w-full"
                    />
                  </button>
                  <p className="text-[11px] text-[#475569] mb-1 truncate">{item.category}</p>
                  <button
                    type="button"
                    onClick={() => onSelectProduct(item)}
                    className="text-left block w-full cursor-pointer"
                  >
                    <h3 className="font-display text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem] group-hover:text-[#1D4ED8] transition-colors">
                      {item.title}
                    </h3>
                  </button>
                </div>

                <div className="flex flex-col gap-2 pt-2.5 mt-2.5 border-t border-[#E2E8F0]">
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                    {formatTRY(item.price)}
                  </span>
                  <button
                    type="button"
                    disabled={item.stock <= 0}
                    onClick={() => onAddToCart(item, item.variants[0] || 'Standart', 1)}
                    className="btn-outline-accent w-full py-2 px-2.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    {item.stock > 0 && <ShoppingBag className="w-3.5 h-3.5 shrink-0" />}
                    <span>{item.stock > 0 ? 'Sepete Ekle' : 'Tükendi'}</span>
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Fullscreen Multi-Image Zoom Lightbox */}
      {zoomOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${currentSlide.label} büyütülmüş görsel`}
          className="fixed inset-0 z-50 bg-[#0F172A]/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
          onClick={() => setZoomOpen(false)}
        >
          <button
            type="button"
            onClick={() => setZoomOpen(false)}
            aria-label="Görseli kapat"
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          {gallery.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveImageIndex((idx) => (idx - 1 + gallery.length) % gallery.length);
                }}
                aria-label="Önceki görsel"
                className="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveImageIndex((idx) => (idx + 1) % gallery.length);
                }}
                aria-label="Sonraki görsel"
                className="absolute right-3 sm:right-6 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/15 border border-white/25 text-white hover:bg-white/25 flex items-center justify-center cursor-pointer transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}

          <div
            className="flex flex-col items-center gap-3 max-w-2xl w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full max-w-[560px] aspect-square rounded-2xl overflow-hidden bg-[#FFFFFF] border border-[#E2E8F0] shadow-2xl">
              <ProductVisual
                imageUrl={currentSlide.url}
                svgVariant={safeImageIndex === 0 ? product.svgVariant : ''}
                title={currentSlide.label}
                category={product.category}
                className="w-full h-full"
              />
            </div>
            <p className="text-xs text-white/90 tabular-nums">
              {currentSlide.label} ({safeImageIndex + 1} / {gallery.length})
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
