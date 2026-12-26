import { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from '../lib/firestoreCompat';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  HandHeart,
  Heart,
  Loader2,
  Mail,
  MapPin,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import type {
  CartItem,
  Product,
  ProductCategory,
  WomenProducerCategory,
  WomenProducerScale,
} from '../types';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  sanitizeSlugId,
  validateWomenProducerApplicationForm,
  WOMEN_PRODUCER_CATEGORIES,
  WOMEN_PRODUCER_LIMITS,
  WOMEN_PRODUCER_SCALES,
} from '../lib/validation';
import { ProductVisual } from './ProductVisual';
import { classifyWomenCraftProduct, type WomenCraftKey } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import { getProductVariantOptions, getVariantOption } from '../lib/productVariants';
import { LiveViewersIndicator } from './LiveViewersIndicator';

const HERO_IMAGE = '/src/assets/images/women_project_hero_1798229213709.jpg';

const WORKSHOP_IMAGES = {
  feretiko: '/src/assets/images/women_producer_feretiko_1798229214653.jpg',
  pantry: '/src/assets/images/women_producer_pantry_1798229215821.jpg',
  bakery: '/src/assets/images/women_producer_bakery_1798229215053.jpg',
  tea: '/src/assets/images/women_producer_tea_herbs_1798229216031.jpg',
} as const;

type CraftFilterKey = 'all' | WomenCraftKey;

const CRAFT_TABS: { key: CraftFilterKey; label: string }[] = [
  { key: 'all', label: 'Tüm Kadın Emeği Seçkisi' },
  { key: 'feretiko', label: 'El Dokuma / Feretiko' },
  { key: 'pantry', label: 'Reçel & Kiler' },
  { key: 'bakery', label: 'Tatlı & Fırın' },
  { key: 'tea', label: 'Çay & Yayla' },
];

const WORKSHOP_SPOTLIGHTS: {
  id: string;
  craft: Exclude<CraftFilterKey, 'all'>;
  district: string;
  title: string;
  summary: string;
  specialty: string;
  image: string;
}[] = [
  {
    id: 'cayeli-feretiko',
    craft: 'feretiko',
    district: 'Çayeli · Rize',
    title: 'Feretiko El Dokuma Tezgâhları',
    summary:
      'Kenevir ve pamuk ipliğinden geleneksel kara tezgâhlarda dokunan coğrafi işaretli Rize bezlerini doğrudan dokuyucu kadınlardan alıyoruz.',
    specialty: 'Masa örtüsü · Şal · Peçete takımı',
    image: WORKSHOP_IMAGES.feretiko,
  },
  {
    id: 'ikizdere-kiler',
    craft: 'pantry',
    district: 'İkizdere & Ardeşen',
    title: 'Yayla Kileri ve Reçel Mutfağı',
    summary:
      'Mevsiminde toplanan yabani likapa, karadut, fındık ve taze fasulye ile katkısız, az şekerli küçük parti kavanozlar hazırlanıyor.',
    specialty: 'Likapa reçeli · Karadut pekmezi · Turşu',
    image: WORKSHOP_IMAGES.pantry,
  },
  {
    id: 'pazar-firin',
    craft: 'bakery',
    district: 'Pazar & Fındıklı',
    title: 'Yöresel Tatlı ve Fırın Atölyesi',
    summary:
      'İncecik açılan el yufkasıyla Laz böreği, anne tarifi enişte lokumu ve doğal meyve pestilleri günlük taze üretimle doğrudan mağazamıza geliyor.',
    specialty: 'Laz böreği · Enişte lokumu · Pestil',
    image: WORKSHOP_IMAGES.bakery,
  },
  {
    id: 'hemsin-cay',
    craft: 'tea',
    district: 'Hemşin & Çamlıhemşin',
    title: 'Organik Çay ve Yayla Şifası',
    summary:
      'Yüksek rakımlı bahçelerden kadınların özenle topladığı ilk hasat organik çaylar, yayla ıhlamuru ve dağ kekiği mevsim tazeliğiyle paketleniyor.',
    specialty: 'Organik Rize çayı · Yayla ıhlamuru · Kekik',
    image: WORKSHOP_IMAGES.tea,
  },
];

const SUPPORT_PILLARS = [
  {
    icon: HandHeart,
    title: 'Doğrudan Satın Alma',
    body: 'Kadın girişimcilerin yöresel ürünlerini konsinye bekletmeden doğrudan satın alıyor, emeğin karşılığını üretim anında ulaştırıyoruz.',
  },
  {
    icon: Truck,
    title: 'Lojistik & Soğuk Zincir Bizden',
    body: 'Paketleme, buz akülü soğuk zincir gönderim, faturalandırma ve Türkiye geneli kargo süreçlerini tamamen Rizeden.net üstlenir.',
  },
  {
    icon: ShieldCheck,
    title: 'Doğal & İzlenebilir Kalite',
    body: 'Her parti katkısız içerik, hijyen ve yöresel reçete uyumu açısından kontrol edilerek sofralarınıza güvenle hazırlanır.',
  },
  {
    icon: Store,
    title: 'Ulusal Vitrin ve Süreklilik',
    body: 'Yerel atölye ve kadın kooperatiflerinin emeği dijital vitrinimizde yıl boyu görünür olur; her sipariş yeni üretimi büyütür.',
  },
];

const PROCESS_STEPS = [
  {
    step: '01',
    title: 'Başvuru ve Ürün Tanıtımı',
    body: 'Rize ve Karadeniz’de yöresel üretim yapan girişimci kadınlar ve kadın kooperatifleri aşağıdaki formdan ürünlerini ve üretim kapasitelerini paylaşır.',
  },
  {
    step: '02',
    title: 'Tadım, Kalite Kontrol ve Alım',
    body: 'Ekibimiz 48 saat içinde iletişim kurar. Numune ve içerik kontrolü tamamlanan ürünler şeffaf birim fiyatla doğrudan Rizeden.net tarafından satın alınır.',
  },
  {
    step: '03',
    title: 'Mağaza Vitrini ve Türkiye’ye Teslimat',
    body: 'Ürünler profesyonel fotoğraflarla Kadın Emeği seçkisinde yerini alır; soğuk zincir ve korumalı paketlemeyle alıcıların kapısına ulaşır.',
  },
];

function EditorialPhoto({
  src,
  alt,
  className = '',
  priority = false,
}: {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#FFF1F2] dark:bg-[#241B1E] text-[#9F1239] dark:text-[#FDA4AF] p-6 text-center ${className}`}
      >
        <HandHeart className="w-8 h-8 mb-2 opacity-80" />
        <span className="text-xs font-medium">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}


interface WomenEntrepreneursViewProps {
  products: Product[];
  cart: CartItem[];
  wishlistIds: Set<string>;
  onSelectProduct: (product: Product) => void;
  onAddToCart: (product: Product, variant: string, quantity?: number) => void;
  onToggleWishlist: (productId: string) => void;
  onOpenCatalog: (category: 'Tümü' | ProductCategory) => void;
  onNotify?: (message: string) => void;
}

export function WomenEntrepreneursView({
  products,
  cart,
  wishlistIds,
  onSelectProduct,
  onAddToCart,
  onToggleWishlist,
  onOpenCatalog,
  onNotify,
}: WomenEntrepreneursViewProps) {
  const [craftFilter, setCraftFilter] = useState<CraftFilterKey>('all');
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  // Producer application form state
  const [applicantName, setApplicantName] = useState('');
  const [workshopName, setWorkshopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [district, setDistrict] = useState('Rize / Merkez');
  const [productCategory, setProductCategory] = useState<WomenProducerCategory>('Reçel & Marmelat');
  const [productionScale, setProductionScale] = useState<WomenProducerScale>(
    'Küçük Ölçekli Ev Üretimi',
  );
  const [productSummary, setProductSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const curatedEntries = useMemo(() => {
    const entries: { product: Product; craft: Exclude<CraftFilterKey, 'all'> }[] = [];
    for (const product of products) {
      if (!product.active) continue;
      const craft = classifyWomenCraftProduct(product);
      if (craft) {
        entries.push({ product, craft });
      }
    }
    return entries;
  }, [products]);

  const craftCounts = useMemo(() => {
    const counts: Record<CraftFilterKey, number> = {
      all: curatedEntries.length,
      feretiko: 0,
      pantry: 0,
      bakery: 0,
      tea: 0,
    };
    for (const item of curatedEntries) {
      counts[item.craft] += 1;
    }
    return counts;
  }, [curatedEntries]);

  const visibleProducts = useMemo(() => {
    if (craftFilter === 'all') return curatedEntries.map((e) => e.product);
    return curatedEntries.filter((e) => e.craft === craftFilter).map((e) => e.product);
  }, [curatedEntries, craftFilter]);

  const [selectedVariantByProduct, setSelectedVariantByProduct] = useState<
    Record<string, string>
  >({});

  const cartQtyByProductVariant = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of cart) {
      const key = `${item.productId}::${item.variant}`;
      map[key] = (map[key] ?? 0) + item.quantity;
    }
    return map;
  }, [cart]);

  function scrollToSection(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function handleJumpToCraft(craft: Exclude<CraftFilterKey, 'all'>) {
    setCraftFilter(craft);
    scrollToSection('kadin-emegi-urunler');
  }

  function handleQuickAdd(product: Product, variantLabel: string) {
    const resolved = getVariantOption(product, variantLabel);
    onAddToCart(product, resolved.label, 1);
    const addedKey = `${product.id}::${resolved.label}`;
    setJustAddedId(addedKey);
    window.setTimeout(() => {
      setJustAddedId((curr) => (curr === addedKey ? null : curr));
    }, 1500);
  }

  async function handleApplicationSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError('');

    const payload = {
      applicantName: applicantName.trim().slice(0, WOMEN_PRODUCER_LIMITS.applicantNameMax),
      workshopName: workshopName.trim().slice(0, WOMEN_PRODUCER_LIMITS.workshopNameMax),
      phone: phone.trim().slice(0, WOMEN_PRODUCER_LIMITS.phoneMax),
      email: email.trim().slice(0, WOMEN_PRODUCER_LIMITS.emailMax),
      district: district.trim().slice(0, WOMEN_PRODUCER_LIMITS.districtMax),
      productCategory,
      productionScale,
      productSummary: productSummary.trim().slice(0, WOMEN_PRODUCER_LIMITS.productSummaryMax),
    };

    const validationError = validateWomenProducerApplicationForm(payload);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const slug = sanitizeSlugId(payload.applicantName, 'uretici').slice(0, 32);
    const randomSuffix = Math.random().toString(36).slice(2, 6);
    const applicationId = `ke-${slug}-${Date.now().toString(36)}-${randomSuffix}`;

    setSubmitting(true);
    try {
      await setDoc(doc(db, 'womenProducerApplications', applicationId), {
        ...payload,
        status: 'Yeni Başvuru',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubmittedRef(applicationId.toUpperCase().slice(0, 18));
      setApplicantName('');
      setWorkshopName('');
      setPhone('');
      setEmail('');
      setDistrict('Rize / Merkez');
      setProductCategory('Reçel & Marmelat');
      setProductionScale('Küçük Ölçekli Ev Üretimi');
      setProductSummary('');
      onNotify?.('Üretici başvurunuz alındı. Ekibimiz en kısa sürede sizinle iletişime geçecek.');
    } catch (err) {
      setFormError('Başvuru gönderilirken bir hata oluştu. Lütfen bilgilerinizi kontrol edip tekrar deneyin.');
      handleFirestoreError(err, OperationType.CREATE, `womenProducerApplications/${applicationId}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-[1280px] mx-auto px-5 md:px-10 py-6 md:py-10 space-y-12 md:space-y-16">
      {/* 1. Editorial Split Hero */}
      <section className="rounded-3xl border border-[#FECDD3]/90 dark:border-[#3F292E] bg-gradient-to-br from-[#FFF8F6] via-[#FFFFFF] to-[#FFF1F2]/75 dark:from-[#1B1618] dark:via-[#171717] dark:to-[#22161A] overflow-hidden shadow-[0_20px_50px_-28px_rgba(159,18,57,0.18)]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-center space-y-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-wide text-[#BE123C] dark:text-[#FDA4AF]">
              <HandHeart className="w-4 h-4 shrink-0" />
              <span>KADIN EMEĞİ DESTEK PROJESİ</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span className="text-[#7C2D12] dark:text-[#FDBA74]">RİZE DOĞRUDAN ALIM MODELİ</span>
            </div>

            <div className="space-y-4">
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.025em] text-[#0F172A] dark:text-white leading-[1.12]">
                Rize’nin Kadın Emeği, Doğrudan Sofranızda
              </h1>
              <p className="text-[15px] sm:text-base text-[#475569] dark:text-[#CBD5E1] leading-relaxed max-w-xl">
                Rize’deki kadın kooperatiflerinin, ev mutfaklarının ve el dokuma tezgâhlarının
                katkısız yöresel ürünlerini aracı olmadan, doğrudan üreticisinden alıyoruz. Soğuk
                zincir, paketleme ve Türkiye geneli teslimat süreçlerini biz üstleniyor; verdiğiniz
                her siparişle bölgedeki kadın girişimcilerin üretim gücüne ortak oluyoruz.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => scrollToSection('kadin-emegi-urunler')}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white bg-gradient-to-b from-[#E11D48] to-[#BE123C] shadow-[0_10px_22px_-6px_rgba(190,18,60,0.48),inset_0_1px_0_rgba(255,255,255,0.22)] hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Kadın Emeği Ürünlerini İncele</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('uretici-basvuru')}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold text-[#9F1239] dark:text-[#FECDD3] bg-white dark:bg-[#241B1E] border border-[#FDA4AF] dark:border-[#6B2D3C] hover:border-[#BE123C] hover:bg-[#FFF1F2] dark:hover:bg-[#2F2025] transition-colors cursor-pointer"
              >
                <span>Üretici Başvurusu Yap</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#64748B] dark:text-[#A3A3A3] pt-1">
              Doğrudan peşin alım · Aracısız tedarik · Soğuk zincir güvencesi · Tüm Türkiye’ye gönderim
            </p>
          </div>

          <div className="lg:col-span-6 relative min-h-[280px] sm:min-h-[360px] lg:min-h-[460px] bg-[#F1F5F9] dark:bg-[#1E1E1E]">
            <EditorialPhoto
              src={HERO_IMAGE}
              alt="Rize’de yöresel el dokuma ve ev yapımı kiler ürünleri hazırlayan girişimci kadınlar"
              priority
              className="w-full h-full"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/82 via-[#0F172A]/35 to-transparent p-5 sm:p-6">
              <p className="text-xs font-medium text-white/95">
                Rize · El dokuma Feretiko, yayla reçelleri, yöresel fırın ve organik çay atölyeleri
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 4-Column Direct-Purchase Support Model Strip */}
      <section aria-label="Destek modelimizin temel ilkeleri">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {SUPPORT_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1A1A1A] p-6 space-y-3"
              >
                <span className="w-10 h-10 rounded-xl bg-[#FFF1F2] dark:bg-[#3A1D25] border border-[#FECDD3] dark:border-[#5E2A38] text-[#BE123C] dark:text-[#FDA4AF] inline-flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </span>
                <h2 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                  {pillar.title}
                </h2>
                <p className="text-[13px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                  {pillar.body}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. How the Support Model Works */}
      <section className="rounded-3xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1A1A1A] p-7 sm:p-9 lg:p-10 space-y-7">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-semibold tracking-wide uppercase text-[#EA580C] dark:text-[#FB923C]">
              Şeffaf İş Birliği Süreci
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] dark:text-white">
              Girişimci Kadınlarla Nasıl Çalışıyoruz?
            </h2>
            <p className="text-sm text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
              Amacımız yalnızca bir listeleme alanı sunmak değil; üretici kadınların satış ve kargo
              stresi yaşamadan emeğinin karşılığını doğrudan alabilmesini sağlamak.
            </p>
          </div>
          <button
            type="button"
            onClick={() => scrollToSection('uretici-basvuru')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#BE123C] dark:text-[#FDA4AF] hover:underline cursor-pointer whitespace-nowrap self-start md:self-auto"
          >
            <span>Başvuru formuna git</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {PROCESS_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-2xl border border-[#E2E8F0] dark:border-[#2C2C2C] bg-[#F8FAFC] dark:bg-[#141414] p-6 space-y-3"
            >
              <span className="font-mono text-xs font-bold tracking-wider text-[#BE123C] dark:text-[#FDA4AF] tabular-nums">
                ADIM {item.step}
              </span>
              <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-white">
                {item.title}
              </h3>
              <p className="text-[13px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Interactive Shoppable Curated Women's Craft Showcase */}
      <section id="kadin-emegi-urunler" className="scroll-mt-24 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold tracking-wide uppercase text-[#BE123C] dark:text-[#FDA4AF]">
              Doğrudan Üreticiden Seçki
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] dark:text-white">
              Kadın Emeği Yöresel Ürünler
            </h2>
            <p className="text-sm text-[#475569] dark:text-[#A3A3A3] max-w-2xl">
              Rize’deki kadın atölyelerinden ve yöresel üretim mutfaklarından doğrudan temin ettiğimiz
              seçili ürünleri hemen sepetinize ekleyerek desteğe ortak olabilirsiniz.
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenCatalog('Tümü')}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#EA580C] dark:text-[#FB923C] hover:underline cursor-pointer whitespace-nowrap self-start lg:self-auto"
          >
            <span>Tüm Mağaza Kataloğu</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Craft Filter Tabs */}
        <div
          role="tablist"
          aria-label="Kadın emeği ürün filtreleri"
          className="flex flex-wrap items-center gap-2"
        >
          {CRAFT_TABS.map((tab) => {
            const isSelected = craftFilter === tab.key;
            const count = craftCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setCraftFilter(tab.key)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#BE123C] text-white shadow-[0_6px_16px_-6px_rgba(190,18,60,0.55)]'
                    : 'bg-[#FFFFFF] dark:bg-[#1C1C1C] text-[#334155] dark:text-[#D4D4D4] border border-[#E2E8F0] dark:border-[#303030] hover:border-[#FDA4AF] hover:text-[#BE123C] dark:hover:text-[#FDA4AF]'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    isSelected ? 'text-white/90' : 'text-[#64748B] dark:text-[#8E8E8E]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Product Grid */}
        {visibleProducts.length === 0 ? (
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1A1A1A] p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-[#0F172A] dark:text-white">
              Bu alt grupta şu an aktif ürün bulunmuyor.
            </p>
            <button
              type="button"
              onClick={() => setCraftFilter('all')}
              className="btn-secondary px-4 py-2 text-xs"
            >
              Tüm Kadın Emeği Ürünlerini Göster
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {visibleProducts.map((product) => {
              const isWishlisted = wishlistIds.has(product.id);
              const variantOptions = getProductVariantOptions(product);
              const selectedLabel =
                selectedVariantByProduct[product.id] ?? variantOptions[0]?.label ?? 'Standart';
              const activeOpt = getVariantOption(product, selectedLabel);
              const cartKey = `${product.id}::${activeOpt.label}`;
              const inCartQty = cartQtyByProductVariant[cartKey] ?? 0;
              const isJustAdded = justAddedId === cartKey;
              const outOfStock = activeOpt.stock <= 0;

              return (
                <article
                  key={product.id}
                  className="group rounded-2xl border border-[#E2E8F0] dark:border-[#2C2C2C] bg-[#FFFFFF] dark:bg-[#1A1A1A] overflow-hidden flex flex-col hover:border-[#FDA4AF] dark:hover:border-[#6B2D3C] hover:shadow-[0_14px_30px_-18px_rgba(15,23,42,0.22)] transition-all"
                >
                  <div className="relative aspect-[4/3] overflow-hidden bg-[#F1F5F9] dark:bg-[#222222]">
                    <button
                      type="button"
                      onClick={() => onSelectProduct(product)}
                      className="block w-full h-full text-left cursor-pointer"
                      aria-label={`${product.title} detaylarını incele`}
                    >
                      <ProductVisual
                        imageUrl={product.imageUrl}
                        svgVariant={product.svgVariant}
                        title={product.title}
                        category={product.category}
                        size="card"
                        className="w-full h-full"
                      />
                    </button>

                    {product.badge && (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#0F172A]/82 text-[#FFFFFF] text-[10px] font-medium tracking-tight max-w-[calc(100%-3.5rem)] truncate pointer-events-none">
                        {product.badge}
                      </span>
                    )}

                    <WomenCraftBadge
                      variant="overlay"
                      className="absolute bottom-2.5 left-2.5"
                    />

                    <button
                      type="button"
                      onClick={() => onToggleWishlist(product.id)}
                      aria-label={isWishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                      aria-pressed={isWishlisted}
                      className={`absolute top-3 right-3 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-md transition-colors cursor-pointer ${
                        isWishlisted
                          ? 'bg-[#BE123C] text-white'
                          : 'bg-white/90 dark:bg-[#1A1A1A]/85 text-[#475569] dark:text-[#D4D4D4] hover:text-[#BE123C]'
                      }`}
                    >
                      <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <div className="p-4 flex flex-col flex-1 justify-between gap-3.5 min-w-0">
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-[11px] font-medium text-[#64748B] dark:text-[#9CA3AF] truncate">
                        {product.category} · {product.dimensions}
                      </p>
                      {!outOfStock && (
                        <LiveViewersIndicator
                          product={product}
                          variant="row"
                          tone="rose"
                          className="text-[11px]"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectProduct(product)}
                        className="text-left block w-full cursor-pointer"
                      >
                        <h3 className="font-display text-[15px] font-semibold text-[#0F172A] dark:text-white group-hover:text-[#BE123C] dark:group-hover:text-[#FDA4AF] line-clamp-2 leading-snug transition-colors">
                          {product.title}
                        </h3>
                      </button>
                      <p className="text-xs text-[#475569] dark:text-[#A3A3A3] line-clamp-2 leading-relaxed">
                        {product.description}
                      </p>
                      {variantOptions.length > 1 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {variantOptions.slice(0, 3).map((opt) => {
                            const selected = opt.label === activeOpt.label;
                            return (
                              <button
                                key={opt.label}
                                type="button"
                                onClick={() =>
                                  setSelectedVariantByProduct((prev) => ({
                                    ...prev,
                                    [product.id]: opt.label,
                                  }))
                                }
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-[#BE123C] bg-[#FFF1F2] text-[#BE123C] dark:border-[#FDA4AF] dark:bg-[#3A1D25] dark:text-[#FECDD3]'
                                    : 'border-[#E2E8F0] dark:border-[#303030] bg-[#F8FAFC] dark:bg-[#222222] text-[#475569] dark:text-[#CBD5E1] hover:border-[#FDA4AF]'
                                }`}
                              >
                                <span>{opt.label}</span>
                                <span className="font-mono text-[10px] opacity-80 tabular-nums">
                                  {formatTRY(opt.price)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[#F1F5F9] dark:border-[#292929] flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0">
                        <p className="font-display text-base font-bold text-[#0F172A] dark:text-white tabular-nums">
                          {formatTRY(activeOpt.price)}
                        </p>
                        <p className="text-[11px] text-[#64748B] dark:text-[#8E8E8E] truncate">
                          {activeOpt.label}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() => handleQuickAdd(product, activeOpt.label)}
                        className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                          isJustAdded
                            ? 'bg-[#16A34A] text-white'
                            : inCartQty > 0
                              ? 'bg-[#FFF1F2] dark:bg-[#3A1D25] text-[#BE123C] dark:text-[#FDA4AF] border border-[#FDA4AF] dark:border-[#6B2D3C] hover:bg-[#BE123C] hover:text-white'
                              : 'bg-[#EA580C] text-white hover:bg-[#C2410C]'
                        }`}
                      >
                        {outOfStock ? (
                          <span>Tükendi</span>
                        ) : isJustAdded ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Eklendi</span>
                          </>
                        ) : inCartQty > 0 ? (
                          <>
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span className="tabular-nums">Sepette ({inCartQty})</span>
                          </>
                        ) : (
                          <>
                            <ShoppingBag className="w-3.5 h-3.5" />
                            <span>Sepete Ekle</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Regional Women Producer Workshops */}
      <section className="space-y-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-semibold tracking-wide uppercase text-[#EA580C] dark:text-[#FB923C]">
            Rize’nin Dört Bir Yanından
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] dark:text-white">
            Desteklediğimiz Yöresel Üretim Alanları
          </h2>
          <p className="text-sm text-[#475569] dark:text-[#A3A3A3]">
            İlçe ilçe Rize’nin el emeği geleneğini yaşatan kadın atölyeleri ve mutfaklarından doğrudan
            alım yapıyoruz.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {WORKSHOP_SPOTLIGHTS.map((workshop) => (
            <article
              key={workshop.id}
              className="rounded-2xl border border-[#E2E8F0] dark:border-[#2C2C2C] bg-[#FFFFFF] dark:bg-[#1A1A1A] overflow-hidden grid grid-cols-1 sm:grid-cols-12"
            >
              <div className="sm:col-span-5 aspect-[4/3] sm:aspect-auto sm:h-full bg-[#F1F5F9] dark:bg-[#222222] overflow-hidden">
                <EditorialPhoto
                  src={workshop.image}
                  alt={workshop.title}
                  className="w-full h-full"
                />
              </div>
              <div className="sm:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF]">
                    {workshop.district}
                  </p>
                  <h3 className="font-display text-lg font-semibold text-[#0F172A] dark:text-white leading-snug">
                    {workshop.title}
                  </h3>
                  <p className="text-[13px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                    {workshop.summary}
                  </p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#F1F5F9] dark:border-[#292929]">
                  <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">{workshop.specialty}</p>
                  <button
                    type="button"
                    onClick={() => handleJumpToCraft(workshop.craft)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-white hover:text-[#BE123C] dark:hover:text-[#FDA4AF] transition-colors cursor-pointer"
                  >
                    <span>Bu alandaki ürünleri gör</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* 6. Real Firestore-Backed Producer Application Form */}
      <section
        id="uretici-basvuru"
        className="scroll-mt-24 rounded-3xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1A1A1A] overflow-hidden"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Left editorial callout */}
          <div className="lg:col-span-5 p-7 sm:p-9 lg:p-10 bg-gradient-to-b from-[#FFF8F6] to-[#FFF1F2]/75 dark:from-[#21171A] dark:to-[#191416] border-b lg:border-b-0 lg:border-r border-[#FECDD3]/80 dark:border-[#3A252B] flex flex-col justify-between gap-8">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide uppercase text-[#BE123C] dark:text-[#FDA4AF]">
                <Sparkles className="w-4 h-4" />
                <span>Üretici Katılım Çağrısı</span>
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A] dark:text-white leading-tight">
                Yöresel Ürünlerinizi Rizeden.net Üzerinden Satışa Sunalım
              </h2>
              <p className="text-sm text-[#475569] dark:text-[#CBD5E1] leading-relaxed">
                Ev yapımı reçel, turşu, pekmez, yöresel tatlı, el dokuma Feretiko, yayla bitkisi
                veya özgün el sanatları üretiyorsanız başvurunuzu iletin. Ürünlerinizi doğrudan
                satın alarak tüm Türkiye’deki alıcılarla buluşturalım.
              </p>

              <ul className="space-y-3 pt-2 text-[13px] text-[#334155] dark:text-[#E5E5E5]">
                <li className="flex items-start gap-2.5">
                  <PackageCheck className="w-4 h-4 text-[#BE123C] dark:text-[#FDA4AF] shrink-0 mt-0.5" />
                  <span>Bireysel kadın üreticiler, ev atölyeleri ve kadın kooperatifleri başvurabilir.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#BE123C] dark:text-[#FDA4AF] shrink-0 mt-0.5" />
                  <span>Giriş ücreti, ilan maliyeti veya komisyon kesintisi yoktur; doğrudan alım yapılır.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <Truck className="w-4 h-4 text-[#BE123C] dark:text-[#FDA4AF] shrink-0 mt-0.5" />
                  <span>Kargo paketlemesi, etiketleme desteği ve fotoğraf çekimi ekibimizce sağlanır.</span>
                </li>
              </ul>
            </div>

            <div className="pt-6 border-t border-[#FECDD3]/70 dark:border-[#3A252B] space-y-2 text-xs text-[#475569] dark:text-[#A3A3A3]">
              <p className="font-semibold text-[#0F172A] dark:text-white">
                Doğrudan İletişim Kanallarımız
              </p>
              <p className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#BE123C] dark:text-[#FDA4AF] shrink-0" />
                <span>Merkez, Rize · Tüm ilçelerden başvurular açıktır</span>
              </p>
              <p className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#BE123C] dark:text-[#FDA4AF] shrink-0" />
                <a
                  href="mailto:destek@rizeden.net"
                  className="hover:text-[#BE123C] dark:hover:text-[#FDA4AF] transition-colors"
                >
                  destek@rizeden.net
                </a>
              </p>
            </div>
          </div>

          {/* Right application form */}
          <div className="lg:col-span-7 p-7 sm:p-9 lg:p-10">
            {submittedRef ? (
              <div className="h-full flex flex-col justify-center items-start space-y-5 py-6">
                <span className="w-12 h-12 rounded-2xl bg-[#ECFDF5] dark:bg-[#143326] text-[#16A34A] dark:text-[#4ADE80] inline-flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </span>
                <div className="space-y-2">
                  <h3 className="font-display text-2xl font-bold text-[#0F172A] dark:text-white">
                    Üretici Başvurunuz Başarıyla Alındı
                  </h3>
                  <p className="text-sm text-[#475569] dark:text-[#A3A3A3] leading-relaxed max-w-lg">
                    Paylaştığınız bilgiler mağaza tedarik ekibimize iletildi. 48 saat içinde
                    telefon numaranız üzerinden sizinle görüşerek numune ve doğrudan alım detaylarını
                    planlayacağız.
                  </p>
                </div>
                <p className="text-xs text-[#64748B] dark:text-[#9CA3AF]">
                  Başvuru Referans Kodu:{' '}
                  <span className="font-mono font-semibold text-[#0F172A] dark:text-white">
                    {submittedRef}
                  </span>
                </p>
                <button
                  type="button"
                  onClick={() => setSubmittedRef(null)}
                  className="btn-secondary px-5 py-2.5 text-xs"
                >
                  Yeni Başvuru Gönder
                </button>
              </div>
            ) : (
              <form onSubmit={handleApplicationSubmit} className="space-y-5" noValidate>
                <div>
                  <h3 className="font-display text-xl font-semibold text-[#0F172A] dark:text-white">
                    Girişimci Kadın Üretici Başvuru Formu
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-[#9CA3AF] mt-1">
                    Üyelik gerekmeden birkaç dakikada ürün bilgilerinizi iletebilirsiniz.
                  </p>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#FCA5A5] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1416] px-4 py-3 text-xs font-medium text-[#991B1B] dark:text-[#FCA5A5]"
                  >
                    {formError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Ad Soyad <span className="text-[#BE123C]">*</span>
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={WOMEN_PRODUCER_LIMITS.applicantNameMax}
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="Örn. Ayşe Yılmaz"
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Atölye / Kooperatif Adı <span className="text-[#94A3B8]">(İsteğe bağlı)</span>
                    </span>
                    <input
                      type="text"
                      maxLength={WOMEN_PRODUCER_LIMITS.workshopNameMax}
                      value={workshopName}
                      onChange={(e) => setWorkshopName(e.target.value)}
                      placeholder="Örn. Çayeli Kadın Emeği Atölyesi"
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Telefon Numarası <span className="text-[#BE123C]">*</span>
                    </span>
                    <input
                      type="tel"
                      required
                      maxLength={WOMEN_PRODUCER_LIMITS.phoneMax}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="05XX XXX XX XX"
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      E-posta <span className="text-[#94A3B8]">(İsteğe bağlı)</span>
                    </span>
                    <input
                      type="email"
                      maxLength={WOMEN_PRODUCER_LIMITS.emailMax}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="ornek@eposta.com"
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      İlçe / Şehir <span className="text-[#BE123C]">*</span>
                    </span>
                    <input
                      type="text"
                      required
                      maxLength={WOMEN_PRODUCER_LIMITS.districtMax}
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      placeholder="Örn. Rize / Pazar"
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C]"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Ürün Grubu <span className="text-[#BE123C]">*</span>
                    </span>
                    <select
                      value={productCategory}
                      onChange={(e) => setProductCategory(e.target.value as WomenProducerCategory)}
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#BE123C] cursor-pointer"
                    >
                      {WOMEN_PRODUCER_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Üretim Ölçeği <span className="text-[#BE123C]">*</span>
                    </span>
                    <select
                      value={productionScale}
                      onChange={(e) => setProductionScale(e.target.value as WomenProducerScale)}
                      className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3 py-2.5 text-sm text-[#0F172A] dark:text-white focus:outline-none focus:border-[#BE123C] cursor-pointer"
                    >
                      {WOMEN_PRODUCER_SCALES.map((scale) => (
                        <option key={scale} value={scale}>
                          {scale}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#334155] dark:text-[#E5E5E5]">
                      Ürettiğiniz Yöresel Ürünler ve Aylık Kapasite{' '}
                      <span className="text-[#BE123C]">*</span>
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                      {productSummary.trim().length}/{WOMEN_PRODUCER_LIMITS.productSummaryMax}
                    </span>
                  </div>
                  <textarea
                    required
                    rows={4}
                    maxLength={WOMEN_PRODUCER_LIMITS.productSummaryMax}
                    value={productSummary}
                    onChange={(e) => setProductSummary(e.target.value)}
                    placeholder="Örn. Ev yapımı şekersiz likapa reçeli (350 g cam kavanoz, aylık 40 kavanoz) ve el dokuma Feretiko masa örtüsü üretiyorum..."
                    className="w-full rounded-xl border border-[#CBD5E1] dark:border-[#363636] bg-[#FFFFFF] dark:bg-[#141414] px-3.5 py-2.5 text-sm text-[#0F172A] dark:text-white placeholder:text-[#94A3B8] focus:outline-none focus:border-[#BE123C] resize-y"
                  />
                </label>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-[11.5px] text-[#64748B] dark:text-[#9CA3AF]">
                    İletişim bilgileriniz yalnızca üretici değerlendirme sürecinde kullanılır.
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold text-white bg-gradient-to-b from-[#E11D48] to-[#BE123C] shadow-[0_8px_20px_-6px_rgba(190,18,60,0.5)] hover:brightness-105 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed transition-all cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Gönderiliyor...</span>
                      </>
                    ) : (
                      <>
                        <HandHeart className="w-4 h-4" />
                        <span>Başvuruyu Gönder</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
