import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Loader2,
  Minus,
  PackageCheck,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Trash2,
  Truck,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CartItem, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { formatTRY } from '../lib/firebase';
import { getProductGallery } from '../lib/productGallery';
import { collection, getDocs, limit, query, where } from '../lib/firestoreCompat';
import { db } from '../lib/firebase';
import { getDemoReviewsForProduct, loadUserReviews } from '../lib/accountData';
import { ProductReviewsTab } from './ProductReviewsTab';
import { ProductVisual } from './ProductVisual';
import { isWomenCraftProduct } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import {
  getPrimaryVariantLabel,
  getProductVariantOptions,
  getVariantCompareAtPrice,
  getVariantOption,
} from '../lib/productVariants';
import { LiveViewersIndicator } from './LiveViewersIndicator';

interface ProductDetailViewProps {
  product: Product;
  allProducts: Product[];
  cart?: CartItem[];
  isWishlisted: boolean;
  onToggleWishlist: (productId: string) => void;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onUpdateCartQuantity?: (productId: string, variant: string, delta: number) => void;
  onRemoveCartItem?: (productId: string, variant: string) => void;
  onOpenCart?: () => void;
  onBuyNow: (product: Product, variant: string, quantity: number) => void;
  onSelectProduct: (product: Product) => void;
  onSelectCategory: (category: ProductCategory) => void;
  onBackToStore: () => void;
  onNotify: (message: string) => void;
  currentUserId?: string;
  currentUserName?: string;
  currentUserEmailVerified?: boolean;
  freeShippingThreshold?: number;
}

interface PairingAdviceResult {
  placementAdvice: string;
  lightingOrCareTip: string;
  pairingSuggestions: string[];
}

type InfoTab = 'description' | 'specs' | 'care' | 'shipping' | 'ai';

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
  'Taze Meyve': {
    originNote: 'Rize’nin Derepazarı, Pazar, Ardeşen ve İkizdere bahçelerinden dalından günlük hasat.',
    storageTitle: 'Taze Muhafaza',
    storageText:
      'Meyvelerinizi teslim aldıktan sonra kutusundan çıkarıp serin, havadar bir ortamda veya buzdolabının sebzelik gözünde saklayınız.',
    serveTitle: 'Olgunlaştırma & Tüketim',
    serveText:
      'Kivi ve cennet hurmasını oda sıcaklığında 2–3 gün bekletip yumuşadığında tüketebilirsiniz; mandalina, likapa ve karayemiş doğrudan tüketime hazırdır.',
    shelfLifeTitle: 'Doğal Bahçe Hasadı',
    shelfLifeText:
      'Hiçbir kimyasal mumlama veya koruyucu kaplama uygulanmadığı için tazeliğini korumak adına 5–7 gün içinde tüketilmesi önerilir.',
    packagingType: 'Havalandırmalı ve darbe emici bölmeli taze meyve kasası',
    assuranceTitle: 'Dalından Günlük Hasat',
    assuranceText: 'Sipariş üzerine bahçeden toplanıp havalandırmalı koruyucu kasalarda kargolanır.',
    quickPrompts: ['En lezzetli saklama yöntemi', 'Meyve salatası & kahvaltı fikri', 'Reçel veya tatlı önerisi'],
  },
  'Rizespor': {
    originNote:
      'Yeşil-mavi Rize taraftar ruhunu yansıtan atkı, bere, kupa ve aksesuar seçkisi (lisanslı formalar satışımızda yer almamaktadır).',
    storageTitle: 'Bakım & Yıkama',
    storageText:
      'Triko atkı ve bere ürünlerini 30°C’de elde veya hassas programda ters çevirerek yıkayıp sererek kurutunuz.',
    serveTitle: 'Kullanım & Hediye',
    serveText:
      'Maç günlerinde, deplasmanlarda veya Rizesporlu sevdiklerinize anlamlı bir hediye olarak özenli ambalajında sunulabilir.',
    shelfLifeTitle: 'Renk & Malzeme Kalitesi',
    shelfLifeText:
      'Seramik kupa ve mine kaplama metal aksesuarların parlaklığını uzun süre koruması için elde nazikçe temizlenmesi tavsiye edilir.',
    packagingType: 'Darbe korumalı özel taraftar gönderi kutusu',
    assuranceTitle: 'Özenli Taraftar Paketleme',
    assuranceText: 'Kırılmaya ve ezilmeye karşı koruyucu kutuda özenle paketlenerek gönderilir.',
    quickPrompts: ['Maç günü kombin önerisi', 'Taraftar hediye seti fikri', 'Uzun ömürlü bakım ipucu'],
  },
  'Yöresel Tatlı & Fırın': {
    originNote: 'Rize’nin coğrafi işaretli taş fırın ve geleneksel el açması tatlı ustalarından günlük üretim.',
    storageTitle: 'Tazelik & Muhafaza',
    storageText:
      'Laz böreğini buzdolabında muhafaza ediniz; Rize simidi, enişte lokumu ve mısır ekmeğini kapalı ambalajda serin yerde saklayınız.',
    serveTitle: 'Isıtma & Servis Önerisi',
    serveText:
      'Rize simidi ve mısır ekmeğini servis öncesi fırında 2–3 dakika ısıtarak ilk piştiği çıtırlığa kavuşturabilirsiniz.',
    shelfLifeTitle: 'Katkısız Fırın Lezzeti',
    shelfLifeText:
      'Koruyucu içermediği için fırın ürünlerini taze olarak tüketebilir ya da mısır ekmeğini dilimleyip dondurucuda saklayabilirsiniz.',
    packagingType: 'Gıdaya uygun taze koruma ve darbe dayanımlı fırın kutusu',
    assuranceTitle: 'Günlük Taze Üretim',
    assuranceText: 'Taze hazırlanıp koruyucu özel kutusuyla özenle gönderilir.',
    quickPrompts: ['Çay saati sunum önerisi', 'Isıtma ve tazeleme ipucu', 'Yanında hangi çay gider?'],
  },
  'Yöresel Kiler & Turşu': {
    originNote: 'Çayeli, Fındıklı ve Kaçkar köylerinden mevsiminde hazırlanmış geleneksel Rize kiler ürünleri.',
    storageTitle: 'Kiler Muhafazası',
    storageText:
      'Kuru bakliyat, mısır unu ve kurutulmuş bitkileri güneş görmeyen serin, kuru ortamda; açılmış turşu kavanozlarını buzdolabında saklayınız.',
    serveTitle: 'Mutfak & Pişirme',
    serveText:
      'Çayeli kuru fasulyesini bir gece önceden ıslatıp köy tereyağıyla ağır ateşte pişiriniz; fasulye turşusunu soğanla kavurarak servis ediniz.',
    shelfLifeTitle: 'Doğal Fermantasyon & Kurutma',
    shelfLifeText:
      'Katkı maddesi ve koruyucu içermez; geleneksel salamura ve doğal kurutma yöntemleriyle lezzetini korur.',
    packagingType: 'Sızdırmaz darbe korumalı kiler ve kavanoz paketi',
    assuranceTitle: 'Sızdırmaz Koruyucu Paket',
    assuranceText: 'Cam kavanoz ve bez torba ürünler sızdırmaz korumalı kolilerde gönderilir.',
    quickPrompts: ['Çayeli fasulyesi pişirme sırrı', 'Turşu kavurması tarifi', 'Saklama koşulları'],
  },
};

const MEASURE_TOKEN_RE = /(\d+(?:[.,]\d+)?)\s*(kg|gr|gram|g|ml|lt|litre|l|adet|cm)\b/i;

function normalizeMeasureUnit(rawUnit: string): string {
  const lower = rawUnit.toLocaleLowerCase('tr-TR');
  if (lower === 'gr' || lower === 'gram') return 'g';
  if (lower === 'lt' || lower === 'litre') return 'L';
  return lower;
}

function resolveVariantDimensions(
  baseDimensions: string | undefined,
  selectedVariant: string,
  defaultVariant: string,
): string {
  const dims = (baseDimensions || '').trim();
  const variant = selectedVariant.trim();
  if (!dims) return variant;
  if (!variant || variant === 'Standart') return dims;

  const variantMeasure = variant.match(MEASURE_TOKEN_RE);
  const dimsMeasure = dims.match(MEASURE_TOKEN_RE);

  let result = dims;

  if (variantMeasure) {
    const formattedMeasure = `${variantMeasure[1]} ${normalizeMeasureUnit(variantMeasure[2])}`;
    if (dimsMeasure) {
      result = result.replace(MEASURE_TOKEN_RE, formattedMeasure);
    } else {
      result = `${formattedMeasure} · ${result}`;
    }
  }

  if (variant !== defaultVariant) {
    const remainder = variant.replace(MEASURE_TOKEN_RE, '').trim();
    if (remainder) {
      const remLower = remainder.toLocaleLowerCase('tr-TR');
      const resultLower = result.toLocaleLowerCase('tr-TR');
      const containerKeywords = [
        'kavanoz',
        'paket',
        'kutu',
        'şişe',
        'kalıp',
        'teker',
        'dilim',
        'blok',
        'kese',
        'torba',
        'kasa',
      ];
      const variantContainer = containerKeywords.find((kw) => remLower.includes(kw));
      const dimsParts = result
        .split('·')
        .map((part) => part.trim())
        .filter(Boolean);

      if (variantContainer && !resultLower.includes(variantContainer)) {
        if (dimsParts.length >= 2) {
          dimsParts[dimsParts.length - 1] = remainder;
          result = dimsParts.join(' · ');
        } else if (variantMeasure) {
          result = `${variantMeasure[1]} ${normalizeMeasureUnit(variantMeasure[2])} · ${remainder}`;
        }
      }
    }
  }

  return result;
}

export function ProductDetailView({
  product,
  allProducts,
  cart = [],
  isWishlisted,
  onToggleWishlist,
  onAddToCart,
  onUpdateCartQuantity,
  onRemoveCartItem,
  onOpenCart,
  onBuyNow,
  onSelectProduct,
  onSelectCategory,
  onBackToStore,
  onNotify,
  currentUserId,
  currentUserName,
  currentUserEmailVerified = false,
  freeShippingThreshold = FREE_SHIPPING_THRESHOLD,
}: ProductDetailViewProps) {
  const resolvedVariantOptions = useMemo(
    () => getProductVariantOptions(product),
    [product],
  );
  const availableVariants = useMemo(
    () => resolvedVariantOptions.map((opt) => opt.label),
    [resolvedVariantOptions],
  );

  const [selectedVariant, setSelectedVariant] = useState(
    () => getPrimaryVariantLabel(product),
  );
  const [relatedVariantByProduct, setRelatedVariantByProduct] = useState<
    Record<string, string>
  >({});
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const addedTimerRef = useRef<number | null>(null);
  const [activeTab, setActiveTab] = useState<InfoTab>('description');
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [galleryDragOffsetPx, setGalleryDragOffsetPx] = useState(0);
  const [isGalleryDragging, setIsGalleryDragging] = useState(false);
  const galleryPointerStartRef = useRef<{
    x: number;
    y: number;
    pointerId: number;
    time: number;
  } | null>(null);
  const galleryAxisLockRef = useRef<'x' | 'y' | null>(null);
  const gallerySuppressClickRef = useRef(false);

  const [note, setNote] = useState('');
  const [advice, setAdvice] = useState<PairingAdviceResult | null>(null);
  const [adviceLoading, setAdviceLoading] = useState(false);
  const [adviceError, setAdviceError] = useState('');

  const [reviewVersion, setReviewVersion] = useState(0);
  const [remoteReviewStats, setRemoteReviewStats] = useState<{
    count: number;
    avg: number;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadReviewStats() {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'reviews'),
            where('productId', '==', product.id),
            where('approved', '==', true),
            limit(100),
          ),
        );
        if (cancelled) return;
        if (snap.empty) {
          setRemoteReviewStats(null);
          return;
        }
        const ratings = snap.docs.map((d) => Number(d.data().rating) || 5);
        const avg = ratings.reduce((sum, r) => sum + r, 0) / ratings.length;
        setRemoteReviewStats({ count: ratings.length, avg });
      } catch {
        if (!cancelled) setRemoteReviewStats(null);
      }
    }
    void loadReviewStats();
    return () => {
      cancelled = true;
    };
  }, [product.id, reviewVersion]);

  const reviewSummary = useMemo(() => {
    if (remoteReviewStats) return remoteReviewStats;
    const demoReviews = getDemoReviewsForProduct(product);
    const userReviews = loadUserReviews().filter((r) => r.productId === product.id);
    const all = [...userReviews, ...demoReviews];
    const count = all.length;
    const avg = count > 0 ? all.reduce((sum, r) => sum + r.rating, 0) / count : 0;
    return { count, avg };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, reviewVersion, remoteReviewStats]);

  const gallery = useMemo(() => getProductGallery(product), [product]);
  const safeImageIndex = Math.min(activeImageIndex, Math.max(0, gallery.length - 1));
  const currentSlide = gallery[safeImageIndex] || {
    url: product.imageUrl,
    label: product.title,
  };

  useEffect(() => {
    setSelectedVariant(getPrimaryVariantLabel(product));
    setQuantity(1);
    setJustAdded(false);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
      addedTimerRef.current = null;
    }
    setActiveTab('description');
    setActiveImageIndex(0);
    setZoomOpen(false);
    setGalleryDragOffsetPx(0);
    setIsGalleryDragging(false);
    galleryPointerStartRef.current = null;
    galleryAxisLockRef.current = null;
    gallerySuppressClickRef.current = false;
    setNote('');
    setAdvice(null);
    setAdviceError('');
  }, [product]);

  useEffect(() => {
    return () => {
      if (addedTimerRef.current !== null) {
        window.clearTimeout(addedTimerRef.current);
      }
    };
  }, []);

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

  function handleGalleryPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (gallery.length <= 1) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    galleryPointerStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
      time: Date.now(),
    };
    galleryAxisLockRef.current = null;
    gallerySuppressClickRef.current = false;
  }

  function handleGalleryPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const start = galleryPointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (!galleryAxisLockRef.current) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dx) > Math.abs(dy)) {
        galleryAxisLockRef.current = 'x';
        setIsGalleryDragging(true);
        if (e.currentTarget.setPointerCapture) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // ignore capture errors on synthetic events
          }
        }
      } else {
        galleryAxisLockRef.current = 'y';
        return;
      }
    }

    if (galleryAxisLockRef.current === 'x') {
      if (Math.abs(dx) > 10) {
        gallerySuppressClickRef.current = true;
      }
      const atStart = safeImageIndex === 0 && dx > 0;
      const atEnd = safeImageIndex === gallery.length - 1 && dx < 0;
      setGalleryDragOffsetPx(atStart || atEnd ? dx * 0.3 : dx);
    }
  }

  function finishGalleryDrag(e: React.PointerEvent<HTMLDivElement>, cancelled = false) {
    const start = galleryPointerStartRef.current;
    if (!start || start.pointerId !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const elapsed = Date.now() - start.time;
    const wasHorizontal = galleryAxisLockRef.current === 'x';

    galleryPointerStartRef.current = null;
    galleryAxisLockRef.current = null;
    setIsGalleryDragging(false);
    setGalleryDragOffsetPx(0);

    if (!cancelled && wasHorizontal && gallery.length > 1) {
      const isSwipe = Math.abs(dx) >= 40 || (Math.abs(dx) >= 24 && elapsed < 260);
      if (isSwipe) {
        if (dx < 0 && safeImageIndex < gallery.length - 1) {
          setActiveImageIndex(safeImageIndex + 1);
        } else if (dx > 0 && safeImageIndex > 0) {
          setActiveImageIndex(safeImageIndex - 1);
        }
      }
      if (Math.abs(dx) > 10) {
        gallerySuppressClickRef.current = true;
      }
    }

    if (e.currentTarget.releasePointerCapture) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore release errors
      }
    }
  }

  function handleGalleryClick() {
    if (gallerySuppressClickRef.current) {
      gallerySuppressClickRef.current = false;
      return;
    }
    setZoomOpen(true);
  }

  const guide = CATEGORY_GUIDES[product.category] ?? CATEGORY_GUIDES['Hediyelik Eşya'];
  const isRizespor = product.category === 'Rizespor';
  const isWomenCraft = isWomenCraftProduct(product);
  const selectedVariantOption = useMemo(
    () => getVariantOption(product, selectedVariant),
    [product, selectedVariant],
  );
  const activePrice = selectedVariantOption.price;
  const activeStock = selectedVariantOption.stock;
  const activeCompareAtPrice = useMemo(
    () => getVariantCompareAtPrice(product, selectedVariant),
    [product, selectedVariant],
  );
  const effectiveProduct = useMemo(
    () => ({
      ...product,
      price: activePrice,
      stock: activeStock,
      compareAtPrice: activeCompareAtPrice,
    }),
    [product, activePrice, activeStock, activeCompareAtPrice],
  );
  const hasDiscount = Boolean(activeCompareAtPrice && activeCompareAtPrice > activePrice);
  const discountPct =
    hasDiscount && activeCompareAtPrice
      ? Math.round(((activeCompareAtPrice - activePrice) / activeCompareAtPrice) * 100)
      : 0;
  const isOutOfStock = activeStock <= 0;

  const resolvedDimensions = useMemo(
    () =>
      resolveVariantDimensions(
        product.dimensions,
        selectedVariant,
        availableVariants[0] || 'Standart',
      ),
    [product.dimensions, selectedVariant, availableVariants],
  );

  const cartQtyByVariant = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      if (item.productId === product.id) {
        map.set(item.variant, (map.get(item.variant) ?? 0) + item.quantity);
      }
    }
    return map;
  }, [cart, product.id]);

  const inCartVariantQty = cartQtyByVariant.get(selectedVariant) ?? 0;
  const displayedQty = inCartVariantQty > 0 ? inCartVariantQty : quantity;
  const lineTotal = activePrice * displayedQty;
  const freeShippingDiff = Math.max(0, freeShippingThreshold - lineTotal);
  const shippingProgressPct =
    freeShippingThreshold > 0
      ? Math.min(100, Math.round((lineTotal / freeShippingThreshold) * 100))
      : 100;

  const isAtMaxCartStock = activeStock > 0 && inCartVariantQty >= activeStock;

  const otherVariantsInCart = useMemo(() => {
    const list: Array<{ variant: string; quantity: number }> = [];
    for (const [variant, qty] of cartQtyByVariant.entries()) {
      if (variant !== selectedVariant && qty > 0) {
        list.push({ variant, quantity: qty });
      }
    }
    return list;
  }, [cartQtyByVariant, selectedVariant]);

  const otherVariantsInCartQty = useMemo(
    () => otherVariantsInCart.reduce((sum, entry) => sum + entry.quantity, 0),
    [otherVariantsInCart],
  );

  const fallbackInStockVariant = useMemo(() => {
    if (!isOutOfStock || resolvedVariantOptions.length <= 1) {
      return null;
    }
    const found = resolvedVariantOptions.find(
      (opt) => opt.label !== selectedVariant && opt.stock > 0,
    );
    return found ? found.label : null;
  }, [isOutOfStock, resolvedVariantOptions, selectedVariant]);

  function clearAddedFeedback() {
    setJustAdded(false);
    if (addedTimerRef.current !== null) {
      window.clearTimeout(addedTimerRef.current);
      addedTimerRef.current = null;
    }
  }

  // Reset transient confirmation & stepper quantity when switching variant
  useEffect(() => {
    clearAddedFeedback();
    setQuantity(1);
  }, [selectedVariant]);

  // Keep selected quantity within active variant's available stock
  useEffect(() => {
    setQuantity((prev) => Math.min(Math.max(1, prev), Math.max(1, activeStock)));
  }, [activeStock]);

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
      <section
        className={
          isRizespor
            ? 'rizespor-jersey-surface border rounded-2xl'
            : 'bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-5 sm:p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)]'
        }
      >
        <div className={isRizespor ? 'rizespor-jersey-veil p-5 sm:p-6' : ''}>
          <div className="grid grid-cols-1 md:grid-cols-[350px_1fr] gap-6 items-stretch">
            {/* Left: Compact ~350px Square Gallery + 5-Thumbnail Strip */}
            <div className="w-full max-w-[350px] mx-auto md:mx-0 space-y-2.5">
              <div
                className={`relative w-full rounded-xl overflow-hidden group select-none touch-pan-y ${
                  isRizespor
                    ? 'bg-[#FFFFFF] keep-light rizespor-photo-frame'
                    : 'border border-[#E2E8F0] bg-[#F8FAFC]'
                }`}
                onPointerDown={handleGalleryPointerDown}
                onPointerMove={handleGalleryPointerMove}
                onPointerUp={(e) => finishGalleryDrag(e, false)}
                onPointerCancel={(e) => finishGalleryDrag(e, true)}
                onDragStart={(e) => e.preventDefault()}
              >
                <button
                  type="button"
                  onClick={handleGalleryClick}
                  aria-label="Görseli büyüt"
                  className={`w-full block overflow-hidden [&_img]:pointer-events-none focus-visible:outline-none focus-visible:ring-2 ${
                    isGalleryDragging ? 'cursor-grabbing' : 'cursor-zoom-in'
                  } ${
                    isRizespor ? 'focus-visible:ring-[#86EFAC]' : 'focus-visible:ring-[#EA580C]'
                  }`}
                >
                  <div
                    className={`flex w-full ${
                      isGalleryDragging
                        ? 'transition-none'
                        : 'transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
                    }`}
                    style={{
                      transform: `translateX(calc(-${safeImageIndex * 100}% + ${galleryDragOffsetPx}px))`,
                    }}
                  >
                    {gallery.map((slide, idx) => (
                      <ProductVisual
                        key={`${slide.url}-${idx}`}
                        imageUrl={slide.url}
                        svgVariant={idx === 0 ? product.svgVariant : ''}
                        title={slide.label}
                        category={product.category}
                        size="detail"
                        priority={Math.abs(idx - safeImageIndex) <= 1}
                        className="w-full shrink-0 aspect-square"
                      />
                    ))}
                  </div>
                </button>

                {product.badge && safeImageIndex === 0 && (
                  <span
                    className={
                      isRizespor
                        ? 'rizespor-badge absolute top-2.5 left-2.5 px-2 py-0.5 rounded text-[10px] font-medium tracking-wide'
                        : 'absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#0F172A]/88 backdrop-blur-sm text-[#FFFFFF] text-[10px] font-medium tracking-wide'
                    }
                  >
                    {product.badge}
                  </span>
                )}

                {isWomenCraft && (
                  <WomenCraftBadge
                    variant="overlay"
                    className="absolute top-2.5 right-2.5"
                  />
                )}

                {gallery.length > 1 && (
                  <>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveImageIndex((idx) => (idx - 1 + gallery.length) % gallery.length);
                      }}
                      aria-label="Önceki görsel"
                      className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/92 keep-light border border-[#E2E8F0] text-[#0F172A] keep-light shadow-xs flex items-center justify-center hover:bg-[#FFFFFF] transition-all cursor-pointer active:scale-95"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveImageIndex((idx) => (idx + 1) % gallery.length);
                      }}
                      aria-label="Sonraki görsel"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#FFFFFF]/92 keep-light border border-[#E2E8F0] text-[#0F172A] keep-light shadow-xs flex items-center justify-center hover:bg-[#FFFFFF] transition-all cursor-pointer active:scale-95"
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
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setZoomOpen(true);
                  }}
                  aria-label="Görseli tam ekran görüntüle"
                  className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFFFFF]/92 keep-light border border-[#E2E8F0] text-[10px] font-medium text-[#0F172A] keep-light hover:bg-[#FFFFFF] transition-colors cursor-pointer"
                >
                  <ZoomIn className="w-3 h-3" />
                  <span>Büyüt</span>
                </button>
              </div>

              {/* Compact 5-Thumbnail Strip */}
              <div className="grid grid-cols-5 gap-2" aria-label="Ürün görselleri">
                {gallery.map((slide, idx) => {
                  const isSelected = idx === safeImageIndex;
                  return (
                    <button
                      key={`${slide.url}-${idx}`}
                      type="button"
                      onMouseEnter={() => setActiveImageIndex(idx)}
                      onFocus={() => setActiveImageIndex(idx)}
                      onClick={() => setActiveImageIndex(idx)}
                      aria-label={slide.label}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`aspect-square rounded-md overflow-hidden border bg-[#FFFFFF] keep-light transition-all cursor-pointer ${
                        isSelected
                          ? isRizespor
                            ? 'border-[#86EFAC] ring-2 ring-[#86EFAC]/55 opacity-100'
                            : 'border-[#EA580C] ring-2 ring-[#EA580C]/25 opacity-100'
                          : isRizespor
                            ? 'border-white/30 opacity-80 hover:opacity-100 hover:border-white/75'
                            : 'border-[#E2E8F0] opacity-75 hover:opacity-100 hover:border-[#94A3B8]'
                      }`}
                    >
                      <ProductVisual
                        imageUrl={slide.url}
                        svgVariant={idx === 0 ? product.svgVariant : ''}
                        title={slide.label}
                        category={product.category}
                        size="thumb"
                        className="w-full h-full"
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Flagship Editorial Product Info & Single-Row Purchase Module */}
            <div className="min-w-0 flex flex-col">
              {/* 1. Brand Kicker, Share Utility, Title & Live Trust Line */}
              <div className="space-y-2.5 pb-4 md:pb-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs min-w-0">
                    <button
                      type="button"
                      onClick={onBackToStore}
                      className={`font-semibold hover:underline cursor-pointer inline-flex items-center gap-1 whitespace-nowrap ${
                        isRizespor ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                      }`}
                    >
                      <span>Rizeden.net</span>
                      <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <span
                      aria-hidden="true"
                      className={isRizespor ? 'text-white/40' : 'text-[#CBD5E1]'}
                    >
                      ·
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectCategory(product.category)}
                      className={`text-xs hover:underline cursor-pointer truncate ${
                        isRizespor ? 'text-white/90 font-medium' : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      {product.category}
                    </button>
                    {isWomenCraft && <WomenCraftBadge variant="inline" className="ml-0.5" />}
                  </div>

                  <button
                    type="button"
                    onClick={handleShare}
                    aria-label="Ürün bağlantısını paylaş"
                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                      isRizespor
                        ? 'text-white/80 hover:text-white hover:bg-white/12'
                        : 'text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Paylaş</span>
                  </button>
                </div>

                <h1
                  className={`font-display text-[24px] sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.18] text-balance ${
                    isRizespor ? 'text-white' : 'text-[#0F172A]'
                  }`}
                >
                  {product.title}
                </h1>

                {/* Quiet Unboxed Rating · Live Availability · SKU Row */}
                <div
                  className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs ${
                    isRizespor ? 'text-white/80' : 'text-[#64748B]'
                  }`}
                >
                  {reviewSummary.count > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          document
                            .getElementById('product-reviews')
                            ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                        }
                        className="inline-flex items-center gap-1.5 cursor-pointer group"
                      >
                        <span
                          className={`inline-flex items-center gap-0.5 ${
                            isRizespor ? 'text-[#FBBF24]' : 'text-[#EA580C]'
                          }`}
                          aria-hidden="true"
                        >
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${
                                star <= Math.round(reviewSummary.avg)
                                  ? 'fill-current'
                                  : isRizespor
                                    ? 'text-white/25'
                                    : 'text-[#CBD5E1]'
                              }`}
                            />
                          ))}
                        </span>
                        <span
                          className={`font-semibold tabular-nums ${
                            isRizespor ? 'text-white' : 'text-[#0F172A]'
                          }`}
                        >
                          {reviewSummary.avg.toFixed(1).replace('.', ',')}
                        </span>
                        <span
                          className={`tabular-nums group-hover:underline ${
                            isRizespor ? 'text-white/75' : 'text-[#64748B]'
                          }`}
                        >
                          ({reviewSummary.count})
                        </span>
                      </button>
                      <span
                        aria-hidden="true"
                        className={isRizespor ? 'text-white/35' : 'text-[#CBD5E1]'}
                      >
                        ·
                      </span>
                    </>
                  )}

                  {isOutOfStock ? (
                    <span
                      className={`font-medium ${
                        isRizespor ? 'text-[#FCA5A5]' : 'text-[#DC2626]'
                      }`}
                    >
                      Tükendi
                    </span>
                  ) : (
                    <LiveViewersIndicator
                      product={product}
                      variant="detail"
                      tone={isRizespor ? 'rizespor' : 'default'}
                      priority
                    />
                  )}

                  {product.sku && (
                    <>
                      <span
                        aria-hidden="true"
                        className={isRizespor ? 'text-white/35' : 'text-[#CBD5E1]'}
                      >
                        ·
                      </span>
                      <span className="font-mono text-[11px] tabular-nums">{product.sku}</span>
                    </>
                  )}
                </div>
              </div>

              {/* 2. Hairline Price & Live Shipping Threshold Band (No Nested Box) */}
              <div
                className={`py-4 md:py-5 border-y flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isRizespor ? 'border-white/20' : 'border-[#E2E8F0]'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <span
                      className={`font-mono text-[32px] sm:text-[36px] font-bold tracking-[-0.03em] tabular-nums leading-none ${
                        isRizespor ? 'text-white' : 'text-[#0F172A]'
                      }`}
                    >
                      {formatTRY(activePrice)}
                    </span>
                    {hasDiscount && activeCompareAtPrice && (
                      <>
                        <span
                          className={`font-mono text-sm line-through tabular-nums ${
                            isRizespor ? 'text-white/55' : 'text-[#94A3B8]'
                          }`}
                        >
                          {formatTRY(activeCompareAtPrice)}
                        </span>
                        <span className="text-xs font-semibold tabular-nums text-[#16A34A] dark:text-[#4ADE80]">
                          %{discountPct} indirim
                        </span>
                      </>
                    )}
                    <span
                      className={`text-xs ${
                        isRizespor ? 'text-white/70' : 'text-[#64748B]'
                      }`}
                    >
                      KDV dahil
                    </span>
                  </div>

                  {!isOutOfStock && displayedQty > 1 && (
                    <p
                      className={`text-xs font-mono tabular-nums ${
                        isRizespor ? 'text-white/80' : 'text-[#64748B]'
                      }`}
                    >
                      {displayedQty} × {formatTRY(activePrice)} ={' '}
                      <strong className={isRizespor ? 'text-white' : 'text-[#0F172A]'}>
                        {formatTRY(lineTotal)}
                      </strong>
                    </p>
                  )}
                </div>

                {/* Live Free-Shipping Progress Readout */}
                <div className="sm:text-right sm:min-w-[195px] space-y-1.5">
                  <div
                    className={`inline-flex sm:justify-end items-center gap-1.5 text-xs font-medium ${
                      freeShippingDiff === 0
                        ? isRizespor
                          ? 'text-[#86EFAC]'
                          : 'text-[#16A34A]'
                        : isRizespor
                          ? 'text-white/90'
                          : 'text-[#475569]'
                    }`}
                  >
                    <Truck
                      className={`w-3.5 h-3.5 shrink-0 ${
                        freeShippingDiff === 0
                          ? isRizespor
                            ? 'text-[#86EFAC]'
                            : 'text-[#16A34A]'
                          : isRizespor
                            ? 'text-[#93C5FD]'
                            : 'text-[#EA580C]'
                      }`}
                    />
                    <span className="tabular-nums">
                      {freeShippingDiff === 0
                        ? 'Bu siparişte kargo ücretsiz'
                        : `Ücretsiz kargoya ${formatTRY(freeShippingDiff)} kaldı`}
                    </span>
                  </div>
                  {freeShippingDiff > 0 && (
                    <div
                      className={`h-1 w-full rounded-full overflow-hidden ${
                        isRizespor ? 'bg-white/20' : 'bg-[#E2E8F0]'
                      }`}
                      aria-hidden="true"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isRizespor ? 'bg-[#86EFAC]' : 'bg-[#EA580C]'
                        }`}
                        style={{ width: `${shippingProgressPct}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 3. Tactile Variant / Gramaj Selector with Live Synchronized Net Weight */}
              {availableVariants.length > 0 && (
                <div className="py-4 md:py-5 md:flex-1 md:flex md:flex-col md:justify-center space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span
                      className={`text-xs font-medium ${
                        isRizespor ? 'text-white/85' : 'text-[#334155]'
                      }`}
                    >
                      Gramaj / Seçenek
                    </span>
                    {resolvedDimensions && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isRizespor ? 'text-[#86EFAC]' : 'text-[#64748B]'
                        }`}
                      >
                        {resolvedDimensions}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {resolvedVariantOptions.map((optMeta) => {
                      const variant = optMeta.label;
                      const active = selectedVariant === variant;
                      const optOutOfStock = optMeta.stock <= 0;
                      const variantCartCount = cartQtyByVariant.get(variant) ?? 0;

                      return (
                        <button
                          key={variant}
                          type="button"
                          onClick={() => setSelectedVariant(variant)}
                          aria-pressed={active}
                          className={`group relative px-3.5 py-2.5 rounded-xl border text-left transition-all duration-150 cursor-pointer active:scale-[0.985] min-w-[126px] ${
                            optOutOfStock ? 'opacity-55' : ''
                          } ${
                            isRizespor
                              ? active
                                ? 'border-[#86EFAC] bg-[#00944E]/55 text-white shadow-[0_4px_14px_-4px_rgba(0,18,36,0.45)]'
                                : 'border-white/22 bg-white/8 text-white/90 hover:border-white/55 hover:bg-white/16'
                              : active
                                ? 'border-[#EA580C] bg-[#FFF7ED] text-[#0F172A] shadow-[0_2px_10px_-4px_rgba(234,88,12,0.28)]'
                                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#94A3B8]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-[13px] font-semibold whitespace-nowrap ${
                                isRizespor
                                  ? 'text-white'
                                  : active
                                    ? 'text-[#C2410C]'
                                    : 'text-[#0F172A]'
                              }`}
                            >
                              {variant}
                            </span>
                            {active && (
                              <span
                                className={`w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 ${
                                  isRizespor
                                    ? 'bg-[#86EFAC] text-[#003D21]'
                                    : 'bg-[#EA580C] text-white'
                                }`}
                              >
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                          </div>

                          {(optMeta || variantCartCount > 0 || optOutOfStock) && (
                            <div
                              className={`mt-1 flex items-center justify-between gap-2 text-[11px] tabular-nums ${
                                isRizespor ? 'text-white/75' : 'text-[#64748B]'
                              }`}
                            >
                              {optMeta && (
                                <span className="font-mono font-medium">
                                  {formatTRY(optMeta.price)}
                                </span>
                              )}
                              {optOutOfStock ? (
                                <span
                                  className={
                                    isRizespor ? 'text-[#FCA5A5]' : 'text-[#DC2626] font-medium'
                                  }
                                >
                                  Tükendi
                                </span>
                              ) : variantCartCount > 0 ? (
                                <span
                                  className={`font-medium ${
                                    isRizespor ? 'text-[#86EFAC]' : 'text-[#16A34A]'
                                  }`}
                                >
                                  Sepette ({variantCartCount})
                                </span>
                              ) : null}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 4. Precision-Aligned Purchase Action Dock (All States & Breakpoints) */}
              <div
                className={`@container mt-auto pt-4 md:pt-5 border-t space-y-2.5 ${
                  isRizespor ? 'border-white/20' : 'border-[#E2E8F0]'
                }`}
              >
                {isOutOfStock ? (
                  /* Out-of-Stock Dock Variations (Stale Cart Item / Switch to In-Stock Variant / Fully Sold Out) */
                  <div
                    className={
                      inCartVariantQty > 0
                        ? 'grid grid-cols-[minmax(0,1fr)_auto_44px] gap-2 items-stretch'
                        : fallbackInStockVariant
                          ? 'grid grid-cols-[minmax(0,1fr)_44px] @[470px]:grid-cols-[minmax(0,1fr)_auto_44px] gap-2 items-stretch'
                          : 'grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-stretch'
                    }
                  >
                    <div
                      role="status"
                      className={`h-11 px-3.5 rounded-xl border inline-flex items-center justify-center gap-2 text-[13px] font-medium select-none min-w-0 ${
                        fallbackInStockVariant && inCartVariantQty === 0
                          ? 'col-span-2 @[470px]:col-span-1'
                          : ''
                      } ${
                        isRizespor
                          ? 'border-white/22 bg-white/10 text-white/80'
                          : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span className="truncate">
                        {inCartVariantQty > 0
                          ? `Tükendi (sepette ${inCartVariantQty})`
                          : fallbackInStockVariant
                            ? 'Bu seçenek tükendi'
                            : 'Geçici olarak tükendi'}
                      </span>
                    </div>

                    {inCartVariantQty > 0 && onRemoveCartItem ? (
                      <button
                        type="button"
                        onClick={() => {
                          clearAddedFeedback();
                          setQuantity(1);
                          onRemoveCartItem(product.id, selectedVariant);
                        }}
                        className={`h-11 px-3.5 rounded-xl border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'border-[#FCA5A5]/55 bg-[#DC2626]/25 text-white hover:bg-[#DC2626] hover:border-[#FCA5A5] focus-visible:ring-[#FCA5A5]'
                            : 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:border-[#DC2626] hover:text-[#FFFFFF] dark:border-[#7F1D1D]/75 dark:bg-[#2A1416] dark:text-[#FCA5A5] dark:hover:bg-[#DC2626] dark:hover:border-[#DC2626] dark:hover:text-[#FFFFFF] focus-visible:ring-[#DC2626]/40'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Kaldır</span>
                      </button>
                    ) : fallbackInStockVariant ? (
                      <button
                        type="button"
                        onClick={() => setSelectedVariant(fallbackInStockVariant)}
                        title={`${fallbackInStockVariant} seçeneğine geç`}
                        className={`group h-11 px-3.5 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'rizespor-btn-jersey focus-visible:ring-[#86EFAC]'
                            : 'btn-outline-accent focus-visible:ring-[#EA580C]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1C1C1C]'
                        }`}
                      >
                        <span>Stoktaki Seçeneğe Geç</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onToggleWishlist(product.id)}
                      aria-label={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      aria-pressed={isWishlisted}
                      title={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      className={`h-11 rounded-xl border inline-flex items-center justify-center gap-1.5 shrink-0 transition-all duration-150 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 ${
                        !fallbackInStockVariant && inCartVariantQty === 0
                          ? 'px-3.5 text-[13px] font-semibold whitespace-nowrap'
                          : 'w-11'
                      } ${
                        isRizespor
                          ? isWishlisted
                            ? 'border-[#86EFAC] bg-[#00944E]/60 text-[#86EFAC] focus-visible:ring-[#86EFAC]'
                            : 'border-white/30 bg-white/12 text-white hover:border-[#86EFAC]/75 hover:bg-white/22 focus-visible:ring-[#86EFAC]'
                          : isWishlisted
                            ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] focus-visible:ring-[#EA580C]/40'
                            : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#475569] hover:border-[#FED7AA] hover:bg-[#FFF7ED] hover:text-[#EA580C] focus-visible:ring-[#EA580C]/40'
                      }`}
                    >
                      <Heart
                        className={`w-[17px] h-[17px] shrink-0 transition-transform duration-150 ${
                          isWishlisted ? 'fill-current scale-105' : ''
                        }`}
                      />
                      {!fallbackInStockVariant && inCartVariantQty === 0 && (
                        <span>{isWishlisted ? 'Favorilerde' : 'Favoriye Ekle'}</span>
                      )}
                    </button>
                  </div>
                ) : (
                  /* In-Stock Purchase Bar: Unified 4-Slot Grid for Both Not-In-Cart and Live-In-Cart States */
                  <div className="grid grid-cols-[104px_minmax(0,1fr)_44px] @[470px]:grid-cols-[104px_minmax(0,1fr)_auto_44px] gap-2 items-stretch">
                    {/* Slot 1: Quantity Stepper (Pre-Add Selector when 0 in cart -> Live Cart Control when >0 in cart) */}
                    <div
                      className={`inline-flex items-center h-11 w-[104px] rounded-xl border overflow-hidden transition-colors ${
                        inCartVariantQty > 0
                          ? isRizespor
                            ? 'border-[#86EFAC]/75 bg-[#00944E]/38 text-white backdrop-blur-xs'
                            : 'border-[#86EFAC] bg-[#F0FDF4] dark:border-[#166534] dark:bg-[#0F2418]'
                          : isRizespor
                            ? 'border-white/28 bg-white/10 text-white backdrop-blur-xs'
                            : 'border-[#CBD5E1] bg-[#FFFFFF]'
                      }`}
                      role="group"
                      aria-label={inCartVariantQty > 0 ? 'Sepetteki ürün adedi' : 'Ürün adedi'}
                    >
                      <button
                        type="button"
                        disabled={inCartVariantQty === 0 && quantity <= 1}
                        onClick={() => {
                          if (inCartVariantQty > 0) {
                            clearAddedFeedback();
                            if (inCartVariantQty <= 1) {
                              setQuantity(1);
                              if (onRemoveCartItem) {
                                onRemoveCartItem(product.id, selectedVariant);
                              } else if (onUpdateCartQuantity) {
                                onUpdateCartQuantity(product.id, selectedVariant, -1);
                              }
                            } else if (onUpdateCartQuantity) {
                              onUpdateCartQuantity(product.id, selectedVariant, -1);
                            }
                          } else {
                            setQuantity((q) => Math.max(1, q - 1));
                          }
                        }}
                        title={
                          inCartVariantQty === 1
                            ? 'Sepetten kaldır'
                            : inCartVariantQty > 1
                              ? 'Sepetteki adedi 1 azalt'
                              : 'Adedi azalt'
                        }
                        aria-label={
                          inCartVariantQty === 1
                            ? 'Ürünü sepetten kaldır'
                            : inCartVariantQty > 1
                              ? 'Sepetteki adedi azalt'
                              : 'Adedi azalt'
                        }
                        className={`w-8 h-full flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed ${
                          inCartVariantQty > 0
                            ? isRizespor
                              ? 'text-white hover:bg-white/18 active:bg-white/25 focus-visible:ring-[#86EFAC]/50'
                              : 'text-[#15803D] hover:bg-[#DCFCE7] active:bg-[#BBF7D0] dark:text-[#86EFAC] dark:hover:bg-[#143322] dark:active:bg-[#19402B] focus-visible:ring-[#16A34A]/40'
                            : isRizespor
                              ? 'text-white/90 hover:text-white hover:bg-white/15 active:bg-white/22 focus-visible:ring-[#86EFAC]/50'
                              : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] active:bg-[#F1F5F9] dark:active:bg-[#2E2E2E] focus-visible:ring-[#EA580C]/40'
                        }`}
                      >
                        <Minus className="w-3.5 h-3.5 stroke-[2.25]" />
                      </button>

                      <span
                        aria-hidden="true"
                        className={`h-5 w-px shrink-0 ${
                          inCartVariantQty > 0
                            ? isRizespor
                              ? 'bg-[#86EFAC]/35'
                              : 'bg-[#BBF7D0] dark:bg-[#166534]/80'
                            : isRizespor
                              ? 'bg-white/25'
                              : 'bg-[#E2E8F0]'
                        }`}
                      />

                      <span
                        aria-live="polite"
                        className={`flex-1 text-center text-sm font-semibold font-mono tabular-nums select-none ${
                          inCartVariantQty > 0
                            ? isRizespor
                              ? 'text-white'
                              : 'text-[#15803D] dark:text-[#86EFAC]'
                            : isRizespor
                              ? 'text-white'
                              : 'text-[#0F172A]'
                        }`}
                      >
                        {displayedQty}
                      </span>

                      <span
                        aria-hidden="true"
                        className={`h-5 w-px shrink-0 ${
                          inCartVariantQty > 0
                            ? isRizespor
                              ? 'bg-[#86EFAC]/35'
                              : 'bg-[#BBF7D0] dark:bg-[#166534]/80'
                            : isRizespor
                              ? 'bg-white/25'
                              : 'bg-[#E2E8F0]'
                        }`}
                      />

                      <button
                        type="button"
                        disabled={
                          inCartVariantQty > 0
                            ? isAtMaxCartStock
                            : quantity >= Math.max(1, activeStock)
                        }
                        onClick={() => {
                          if (inCartVariantQty > 0) {
                            if (isAtMaxCartStock) return;
                            clearAddedFeedback();
                            if (onUpdateCartQuantity) {
                              onUpdateCartQuantity(product.id, selectedVariant, 1);
                            } else {
                              onAddToCart(effectiveProduct, selectedVariant, 1);
                            }
                          } else {
                            setQuantity((q) => Math.min(Math.max(1, activeStock), q + 1));
                          }
                        }}
                        title={
                          (inCartVariantQty > 0 ? isAtMaxCartStock : quantity >= activeStock)
                            ? 'Maksimum stok adedine ulaşıldı'
                            : inCartVariantQty > 0
                              ? 'Sepetteki adedi 1 artır'
                              : 'Adedi artır'
                        }
                        aria-label={
                          inCartVariantQty > 0 ? 'Sepetteki adedi artır' : 'Adedi artır'
                        }
                        className={`w-8 h-full flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed ${
                          inCartVariantQty > 0
                            ? isRizespor
                              ? 'text-white hover:bg-white/18 active:bg-white/25 focus-visible:ring-[#86EFAC]/50'
                              : 'text-[#15803D] hover:bg-[#DCFCE7] active:bg-[#BBF7D0] dark:text-[#86EFAC] dark:hover:bg-[#143322] dark:active:bg-[#19402B] focus-visible:ring-[#16A34A]/40'
                            : isRizespor
                              ? 'text-white/90 hover:text-white hover:bg-white/15 active:bg-white/22 focus-visible:ring-[#86EFAC]/50'
                              : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] active:bg-[#F1F5F9] dark:active:bg-[#2E2E2E] focus-visible:ring-[#EA580C]/40'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
                      </button>
                    </div>

                    {/* Slot 2: Primary CTA (Sepete Ekle -> Confirmed Sepete Git without duplicating) */}
                    {inCartVariantQty > 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenCart) {
                            onOpenCart();
                          }
                        }}
                        className={`group col-span-2 @[470px]:col-span-1 h-11 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0 focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'rizespor-btn-jersey-active focus-visible:ring-[#86EFAC]'
                            : 'rounded-xl bg-[#16A34A] hover:bg-[#15803D] active:scale-[0.985] text-[#FFFFFF] border border-[#15803D] shadow-[0_1px_2px_rgba(15,23,42,0.12),0_4px_12px_-3px_rgba(22,163,74,0.34),inset_0_1px_0_rgba(255,255,255,0.22)] transition-all duration-150 cursor-pointer focus-visible:ring-[#16A34A]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1C1C1C]'
                        }`}
                      >
                        <Check className="w-4 h-4 shrink-0 stroke-[2.5]" />
                        <span className="truncate">
                          {justAdded ? 'Sepete Eklendi' : 'Sepete Git'}
                        </span>
                        {!justAdded && (
                          <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          onAddToCart(effectiveProduct, selectedVariant, quantity);
                          setJustAdded(true);
                          if (addedTimerRef.current !== null) {
                            window.clearTimeout(addedTimerRef.current);
                          }
                          addedTimerRef.current = window.setTimeout(() => {
                            setJustAdded(false);
                            addedTimerRef.current = null;
                          }, 1100);
                        }}
                        className={`col-span-2 @[470px]:col-span-1 h-11 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap min-w-0 focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'rizespor-btn-jersey focus-visible:ring-[#86EFAC]'
                            : 'btn-primary focus-visible:ring-[#EA580C]/50 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1C1C1C]'
                        }`}
                      >
                        <ShoppingBag className="w-4 h-4 shrink-0" />
                        <span className="truncate">Sepete Ekle</span>
                      </button>
                    )}

                    {/* Slot 3: Secondary CTA (Hemen Al when 0 in cart -> Instant Remove Kaldır when >0 in cart) */}
                    {inCartVariantQty > 0 && onRemoveCartItem ? (
                      <button
                        type="button"
                        onClick={() => {
                          clearAddedFeedback();
                          setQuantity(1);
                          onRemoveCartItem(product.id, selectedVariant);
                        }}
                        aria-label={`${product.title} (${selectedVariant}) seçeneğini sepetten kaldır`}
                        title="Bu seçeneği sepetten tamamen kaldır"
                        className={`col-span-2 @[470px]:col-span-1 h-11 px-3.5 rounded-xl border text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'border-[#FCA5A5]/55 bg-[#DC2626]/22 text-white hover:bg-[#DC2626] hover:border-[#FCA5A5] focus-visible:ring-[#FCA5A5]'
                            : 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626] hover:bg-[#DC2626] hover:border-[#DC2626] hover:text-[#FFFFFF] dark:border-[#7F1D1D]/75 dark:bg-[#2A1416] dark:text-[#FCA5A5] dark:hover:bg-[#DC2626] dark:hover:border-[#DC2626] dark:hover:text-[#FFFFFF] focus-visible:ring-[#DC2626]/40'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Kaldır</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (inCartVariantQty > 0 && onOpenCart) {
                            onOpenCart();
                          } else {
                            onBuyNow(effectiveProduct, selectedVariant, quantity);
                          }
                        }}
                        className={`group col-span-2 @[470px]:col-span-1 h-11 px-4 text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 ${
                          isRizespor
                            ? 'rizespor-btn-jersey-ghost focus-visible:ring-[#86EFAC]'
                            : 'btn-outline-accent focus-visible:ring-[#EA580C]/40 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#1C1C1C]'
                        }`}
                      >
                        <span>Hemen Al</span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5" />
                      </button>
                    )}

                    {/* Slot 4: Wishlist Toggle (Always Aligned on Same Row / Grid Column) */}
                    <button
                      type="button"
                      onClick={() => onToggleWishlist(product.id)}
                      aria-label={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      aria-pressed={isWishlisted}
                      title={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      className={`w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 transition-all duration-150 cursor-pointer active:scale-95 focus-visible:outline-none focus-visible:ring-2 ${
                        isRizespor
                          ? isWishlisted
                            ? 'border-[#86EFAC] bg-[#00944E]/60 text-[#86EFAC] focus-visible:ring-[#86EFAC]'
                            : 'border-white/30 bg-white/12 text-white hover:border-[#86EFAC]/75 hover:bg-white/22 focus-visible:ring-[#86EFAC]'
                          : isWishlisted
                            ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] focus-visible:ring-[#EA580C]/40'
                            : 'border-[#CBD5E1] bg-[#FFFFFF] text-[#475569] hover:border-[#FED7AA] hover:bg-[#FFF7ED] hover:text-[#EA580C] focus-visible:ring-[#EA580C]/40'
                      }`}
                    >
                      <Heart
                        className={`w-[17px] h-[17px] transition-transform duration-150 ${
                          isWishlisted ? 'fill-current scale-105' : ''
                        }`}
                      />
                    </button>
                  </div>
                )}

                {/* Contextual Live Status Line (Zero Duplication with Main Row Actions) */}
                {inCartVariantQty > 0 && !isOutOfStock ? (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs pt-0.5 ${
                      isRizespor ? 'text-white/85' : 'text-[#475569]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5 tabular-nums min-w-0">
                      <Check
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isRizespor ? 'text-[#86EFAC]' : 'text-[#16A34A]'
                        }`}
                      />
                      <span className="truncate">
                        Sepette{' '}
                        <strong className={isRizespor ? 'text-white' : 'text-[#0F172A]'}>
                          {inCartVariantQty} adet
                          {selectedVariant && selectedVariant !== 'Standart'
                            ? ` · ${selectedVariant}`
                            : ''}
                        </strong>{' '}
                        ({formatTRY(inCartVariantQty * activePrice)})
                      </span>
                    </span>

                    {isAtMaxCartStock ? (
                      <span
                        className={`font-medium shrink-0 ${
                          isRizespor ? 'text-[#FDE68A]' : 'text-[#D97706]'
                        }`}
                      >
                        Maksimum stok adedine ulaştınız
                      </span>
                    ) : otherVariantsInCartQty > 0 ? (
                      <span
                        className={`tabular-nums shrink-0 ${
                          isRizespor ? 'text-white/75' : 'text-[#64748B]'
                        }`}
                      >
                        +{otherVariantsInCartQty} adet diğer seçenek sepette
                      </span>
                    ) : null}
                  </div>
                ) : otherVariantsInCart.length > 0 ? (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs pt-0.5 ${
                      isRizespor ? 'text-white/80' : 'text-[#475569]'
                    }`}
                  >
                    <span className="tabular-nums min-w-0 truncate">
                      Sepetinizde bu ürünün{' '}
                      <strong className={isRizespor ? 'text-white' : 'text-[#0F172A]'}>
                        {otherVariantsInCart
                          .map((entry) => `${entry.variant} (${entry.quantity})`)
                          .join(', ')}
                      </strong>{' '}
                      seçeneği var.
                    </span>
                    {onOpenCart && (
                      <button
                        type="button"
                        onClick={onOpenCart}
                        className={`font-semibold hover:underline cursor-pointer inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${
                          isRizespor ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                        }`}
                      >
                        <span>Sepete git</span>
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ) : isOutOfStock && fallbackInStockVariant ? (
                  <p
                    className={`text-xs pt-0.5 ${
                      isRizespor ? 'text-white/80' : 'text-[#64748B]'
                    }`}
                  >
                    <strong className={isRizespor ? 'text-[#86EFAC]' : 'text-[#0F172A]'}>
                      {fallbackInStockVariant}
                    </strong>{' '}
                    seçeneği şu an stokta mevcut.
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          {/* Full-Width 3-Column Shipping & Delivery Assurance Strip */}
          <div
            className={`mt-5 pt-5 border-t grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x ${
              isRizespor
                ? 'border-white/20 divide-white/20'
                : 'border-[#E2E8F0] divide-[#E2E8F0]'
            }`}
          >
            <div className="flex items-start gap-2.5 pb-3.5 md:pb-0 md:pr-5">
              <Clock
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isRizespor ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                }`}
              />
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold ${
                    isRizespor ? 'text-white' : 'text-[#0F172A]'
                  }`}
                >
                  12:00’den önce verilen siparişler bugün kargoda
                </p>
                <p
                  className={`text-[11px] mt-0.5 leading-snug ${
                    isRizespor ? 'text-white/80' : 'text-[#475569]'
                  }`}
                >
                  12:00 sonrası verilen siparişler ertesi iş günü Rize’den özenle hazırlanıp kargolanır.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 py-3.5 md:py-0 md:px-5">
              <PackageCheck
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isRizespor ? 'text-[#93C5FD]' : 'text-[#EA580C]'
                }`}
              />
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold ${
                    isRizespor ? 'text-white' : 'text-[#0F172A]'
                  }`}
                >
                  {guide.assuranceTitle}
                </p>
                <p
                  className={`text-[11px] mt-0.5 leading-snug ${
                    isRizespor ? 'text-white/80' : 'text-[#475569]'
                  }`}
                >
                  {guide.assuranceText}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-3.5 md:pt-0 md:pl-5">
              <ShieldCheck
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  isRizespor ? 'text-[#86EFAC]' : 'text-[#EA580C]'
                }`}
              />
              <div className="min-w-0">
                <p
                  className={`text-xs font-semibold ${
                    isRizespor ? 'text-white' : 'text-[#0F172A]'
                  }`}
                >
                  {freeShippingDiff === 0
                    ? 'Bu siparişte ücretsiz kargo'
                    : `${formatTRY(freeShippingThreshold)} ve üzeri ücretsiz kargo`}
                </p>
                <p
                  className={`text-[11px] mt-0.5 leading-snug ${
                    isRizespor ? 'text-white/80' : 'text-[#475569]'
                  }`}
                >
                  Kargoda hasar veya eksik teslimatta koşulsuz değişim güvencesi.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Customer Reviews Section (positioned prominently above product description) */}
      <section
        id="product-reviews"
        aria-labelledby="product-reviews-heading"
        className={`rounded-2xl border bg-[#FFFFFF] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)] ${
          isRizespor ? 'border-[#00703C]/30 dark:border-[#34D399]/25' : 'border-[#E2E8F0]'
        }`}
      >
        <div
          className={
            isRizespor
              ? 'rizespor-jersey-surface border-b border-white/15'
              : 'flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#FFF7ED]/60 dark:bg-[#242424] px-5 sm:px-7 py-4'
          }
        >
          <div
            className={
              isRizespor
                ? 'rizespor-jersey-veil flex flex-wrap items-center justify-between gap-3 px-5 sm:px-7 py-4'
                : 'contents'
            }
          >
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="product-reviews-heading"
                className={`font-display text-lg sm:text-xl font-semibold ${
                  isRizespor ? 'text-white' : 'text-[#0F172A]'
                }`}
              >
                Müşteri Yorumları
              </h2>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md border text-xs font-semibold tabular-nums ${
                  isRizespor
                    ? 'bg-white/15 border-white/30 text-[#FBBF24]'
                    : 'bg-[#FFFFFF] border-[#FED7AA] text-[#EA580C]'
                }`}
              >
                <Star className="w-3.5 h-3.5 fill-current" />
                <span className={isRizespor ? 'text-white' : ''}>
                  {reviewSummary.avg.toFixed(1).replace('.', ',')}
                </span>
              </span>
            </div>
            <span
              className={`text-xs font-medium tabular-nums ${
                isRizespor ? 'text-white/85' : 'text-[#475569]'
              }`}
            >
              {reviewSummary.count} değerlendirme
            </span>
          </div>
        </div>

        <div className="p-5 sm:p-7">
          <ProductReviewsTab
            product={product}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            currentUserEmailVerified={currentUserEmailVerified}
            onNotify={onNotify}
            onReviewsChanged={() => setReviewVersion((v) => v + 1)}
          />
        </div>
      </section>

      {/* Classic Marketplace Full-Width Tabbed Details Section */}
      <section
        id="product-details-tabs"
        className={`rounded-2xl border bg-[#FFFFFF] overflow-hidden shadow-[0_1px_3px_rgba(15,23,42,0.03)] ${
          isRizespor ? 'border-[#00703C]/30 dark:border-[#34D399]/25' : 'border-[#E2E8F0]'
        }`}
      >
        <div
          role="tablist"
          aria-label="Ürün bilgileri"
          className={
            isRizespor
              ? 'rizespor-jersey-surface border-b border-white/15'
              : 'flex overflow-x-auto border-b border-[#E2E8F0] bg-[#F8FAFC] px-3 sm:px-5 pt-2.5 gap-1'
          }
        >
          <div
            className={
              isRizespor
                ? 'rizespor-jersey-veil flex overflow-x-auto px-3 sm:px-5 pt-2.5 gap-1'
                : 'contents'
            }
          >
            {(
              [
                { id: 'description', label: 'Ürün Açıklaması' },
                { id: 'specs', label: 'Ürün Özellikleri' },
                { id: 'care', label: 'Saklama & Kullanım' },
                { id: 'shipping', label: 'Kargo & İade' },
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
                    isRizespor
                      ? active
                        ? 'border-[#86EFAC] text-[#00592E] dark:text-[#86EFAC] bg-[#FFFFFF] dark:bg-[#1C1C1C] rounded-t-lg font-semibold'
                        : 'border-transparent text-white/80 hover:text-white'
                      : active
                        ? 'border-[#EA580C] text-[#EA580C] bg-[#FFFFFF] rounded-t-lg font-semibold'
                        : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.icon && <Sparkles className="w-3.5 h-3.5" />}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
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
                  {resolvedDimensions || product.dimensions}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#FFFFFF] md:bg-[#F8FAFC]">
                <dt className="text-[#475569]">Menşei</dt>
                <dd className="text-[#0F172A] text-right">Rize, Türkiye</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Mevcut Seçenekler</dt>
                <dd className="text-[#0F172A] text-right">
                  {resolvedVariantOptions
                    .map((opt) => `${opt.label} (${formatTRY(opt.price)})`)
                    .join(' · ')}
                </dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#FFFFFF] md:bg-[#F8FAFC]">
                <dt className="text-[#475569]">Paketleme Tipi</dt>
                <dd className="text-[#0F172A] text-right">{guide.assuranceTitle}</dd>
              </div>
              <div className="flex justify-between gap-4 px-4 py-3 bg-[#F8FAFC] md:bg-[#FFFFFF]">
                <dt className="text-[#475569]">Satış Durumu</dt>
                <dd className="text-[#0F172A] text-right">
                  {isOutOfStock ? 'Tükendi' : 'Satışta · Gönderime Hazır'}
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
                <Truck
                  className={`w-5 h-5 ${
                    isRizespor ? 'text-[#00703C] dark:text-[#6EE7B7]' : 'text-[#EA580C]'
                  }`}
                />
                <p className="text-sm font-semibold text-[#0F172A]">Ücretsiz Kargo Fırsatı</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {formatTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri siparişlerde Türkiye’nin dört bir
                  yanına ücretsiz kargo uygulanır.
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <PackageCheck
                  className={`w-5 h-5 ${
                    isRizespor ? 'text-[#004B9B] dark:text-[#60A5FA]' : 'text-[#EA580C]'
                  }`}
                />
                <p className="text-sm font-semibold text-[#0F172A]">{guide.assuranceTitle}</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  {guide.assuranceText} 12:00’den önce verilen siparişler bugün kargoda,
                  sonraki siparişler ertesi iş günü Rize’den kargolanır.
                </p>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <ShieldCheck
                  className={`w-5 h-5 ${
                    isRizespor ? 'text-[#00703C] dark:text-[#6EE7B7]' : 'text-[#EA580C]'
                  }`}
                />
                <p className="text-sm font-semibold text-[#0F172A]">Hasar & Memnuniyet Güvencesi</p>
                <p className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                  Kargoda yaşanabilecek herhangi bir hasar veya eksik teslimatta koşulsuz değişim
                  veya iade desteği sağlanır.
                </p>
              </div>
            </div>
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
                    className={`px-3 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] text-xs font-medium text-[#0F172A] transition-colors cursor-pointer ${
                      isRizespor
                        ? 'hover:border-[#00703C] hover:text-[#006635] dark:hover:text-[#86EFAC] hover:bg-[#00703C]/10'
                        : 'hover:border-[#EA580C] hover:text-[#EA580C] hover:bg-[#FFF7ED]'
                    }`}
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
                  placeholder={
                    isRizespor
                      ? 'Örn: Maç günü kombin ve taraftar hediye seti önerisi...'
                      : 'Örn: Hafta sonu kalabalık köy kahvaltısı için sunum önerisi...'
                  }
                  className={`flex-1 px-4 py-2.5 rounded-xl text-sm bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:ring-2 ${
                    isRizespor
                      ? 'focus:border-[#00703C] focus:ring-[#00703C]/15'
                      : 'focus:border-[#EA580C] focus:ring-[#EA580C]/15'
                  }`}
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
                    <p
                      className={`text-xs font-semibold mb-1 ${
                        isRizespor ? 'text-[#00703C] dark:text-[#6EE7B7]' : 'text-[#EA580C]'
                      }`}
                    >
                      Sunum & Kullanım
                    </p>
                    <p className="text-[#0F172A]">{advice.placementAdvice}</p>
                  </div>
                  <div className="pt-2 border-t border-[#E2E8F0]">
                    <p
                      className={`text-xs font-semibold mb-1 ${
                        isRizespor ? 'text-[#004B9B] dark:text-[#60A5FA]' : 'text-[#EA580C]'
                      }`}
                    >
                      Saklama & Bakım
                    </p>
                    <p className="text-[#334155]">{advice.lightingOrCareTip}</p>
                  </div>
                  {advice.pairingSuggestions?.length > 0 && (
                    <div className="pt-2 border-t border-[#E2E8F0]">
                      <p className="text-xs font-semibold text-[#0F172A] mb-1">
                        Yakışan Eşleşmeler
                      </p>
                      <p
                        className={`font-medium text-xs sm:text-sm ${
                          isRizespor ? 'text-[#00703C] dark:text-[#86EFAC]' : 'text-[#EA580C]'
                        }`}
                      >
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
              className={`text-xs font-medium hover:underline whitespace-nowrap shrink-0 cursor-pointer ${
                isRizespor ? 'text-[#00703C] dark:text-[#86EFAC]' : 'text-[#EA580C]'
              }`}
            >
              Tüm Ürünler →
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {relatedProducts.map((item) => {
              const itemIsRizespor = item.category === 'Rizespor';
              const itemIsWomenCraft = isWomenCraftProduct(item);
              const itemOptions = getProductVariantOptions(item);
              const activeRelatedLabel =
                relatedVariantByProduct[item.id] ?? itemOptions[0]?.label ?? 'Standart';
              const activeRelatedOpt = getVariantOption(item, activeRelatedLabel);
              const relatedOutOfStock = activeRelatedOpt.stock <= 0;

              if (itemIsRizespor) {
                return (
                  <article
                    key={item.id}
                    className="group rizespor-card-unified border rounded-xl flex flex-col min-w-0 transition-transform duration-200 hover:-translate-y-0.5"
                  >
                    <div className="p-2.5">
                      <div className="relative rounded-lg overflow-hidden bg-[#FFFFFF] keep-light rizespor-photo-frame">
                        <button
                          type="button"
                          onClick={() => onSelectProduct(item)}
                          className="w-full block cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EFAC]"
                        >
                          <ProductVisual
                            imageUrl={item.imageUrl}
                            svgVariant={item.svgVariant}
                            title={item.title}
                            category={item.category}
                            size="card"
                            className="aspect-square w-full"
                          />
                        </button>
                        {item.badge && (
                          <span className="rizespor-badge absolute top-2 left-2 px-2 py-0.5 rounded text-[10px] font-medium max-w-[calc(100%-1rem)] truncate pointer-events-none">
                            {item.badge}
                          </span>
                        )}
                        {itemIsWomenCraft && (
                          <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
                        )}
                      </div>
                    </div>

                    <div className="rizespor-panel-jersey flex-1 flex flex-col justify-between p-2.5 pb-3 min-w-0">
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-1.5 mb-1 min-w-0">
                          <p className="text-[11px] font-semibold text-[#86EFAC] truncate">
                            {item.category}
                          </p>
                          {!relatedOutOfStock && (
                            <LiveViewersIndicator product={item} variant="card" tone="rizespor" />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectProduct(item)}
                          className="text-left block w-full cursor-pointer"
                        >
                          <h3 className="font-display text-sm font-medium text-white leading-snug line-clamp-2 min-h-[2.45rem] group-hover:text-[#BBF7D0] transition-colors">
                            {item.title}
                          </h3>
                        </button>
                        {itemOptions.length > 1 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {itemOptions.slice(0, 3).map((opt) => {
                              const selected = opt.label === activeRelatedOpt.label;
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  onClick={() =>
                                    setRelatedVariantByProduct((prev) => ({
                                      ...prev,
                                      [item.id]: opt.label,
                                    }))
                                  }
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                    selected
                                      ? 'border-[#86EFAC] bg-[#00944E]/60 text-white'
                                      : 'border-white/25 bg-white/10 text-white/80 hover:border-white/55'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 pt-2.5 mt-2.5 border-t border-white/20">
                        <span className="font-mono text-sm font-bold tabular-nums text-white">
                          {formatTRY(activeRelatedOpt.price)}
                        </span>
                        <button
                          type="button"
                          disabled={relatedOutOfStock}
                          onClick={() => onAddToCart(item, activeRelatedOpt.label, 1)}
                          className="rizespor-btn-jersey w-full min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                        >
                          {!relatedOutOfStock && <ShoppingBag className="w-3.5 h-3.5 shrink-0" />}
                          <span className="truncate">
                            {!relatedOutOfStock ? 'Sepete Ekle' : 'Tükendi'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={item.id}
                  className="group bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-2.5 flex flex-col justify-between transition-all duration-200 hover:border-[#CBD5E1] hover:-translate-y-0.5 min-w-0 overflow-hidden"
                >
                  <div className="min-w-0">
                    <div className="relative rounded-lg overflow-hidden mb-2 bg-[#F8FAFC]">
                      <button
                        type="button"
                        onClick={() => onSelectProduct(item)}
                        className="w-full block cursor-pointer"
                      >
                        <ProductVisual
                          imageUrl={item.imageUrl}
                          svgVariant={item.svgVariant}
                          title={item.title}
                          category={item.category}
                          size="card"
                          className="aspect-square w-full"
                        />
                      </button>
                      {item.badge && (
                        <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-[#0F172A]/82 text-[#FFFFFF] text-[10px] font-medium max-w-[calc(100%-1rem)] truncate pointer-events-none">
                          {item.badge}
                        </span>
                      )}
                      {itemIsWomenCraft && (
                        <WomenCraftBadge variant="overlay" className="absolute bottom-2 left-2" />
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 mb-1 min-w-0">
                      <p className="text-[11px] text-[#475569] truncate">{item.category}</p>
                      {!relatedOutOfStock && (
                        <LiveViewersIndicator product={item} variant="card" tone="default" />
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(item)}
                      className="text-left block w-full cursor-pointer"
                    >
                      <h3 className="font-display text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem] group-hover:text-[#EA580C] transition-colors">
                        {item.title}
                      </h3>
                    </button>
                    {itemOptions.length > 1 && (
                      <div className="flex flex-wrap gap-1 mt-2">
                        {itemOptions.slice(0, 3).map((opt) => {
                          const selected = opt.label === activeRelatedOpt.label;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() =>
                                setRelatedVariantByProduct((prev) => ({
                                  ...prev,
                                  [item.id]: opt.label,
                                }))
                              }
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                selected
                                  ? 'border-[#EA580C] bg-[#FFF7ED] text-[#C2410C]'
                                  : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#94A3B8]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 pt-2.5 mt-2.5 border-t border-[#E2E8F0]">
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {formatTRY(activeRelatedOpt.price)}
                    </span>
                    <button
                      type="button"
                      disabled={relatedOutOfStock}
                      onClick={() => onAddToCart(item, activeRelatedOpt.label, 1)}
                      className="btn-outline-accent w-full min-w-0 py-2 px-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      {!relatedOutOfStock && <ShoppingBag className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">
                        {!relatedOutOfStock ? 'Sepete Ekle' : 'Tükendi'}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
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
                size="full"
                priority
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
