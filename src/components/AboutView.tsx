import { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from '../lib/firestoreCompat';
import {
  ArrowRight,
  ChevronDown,
  Clock,
  HandHeart,
  Mail,
  MapPin,
  Package,
  Phone,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Store,
  Truck,
} from 'lucide-react';
import type { CategoryRecord, Product, ProductCategory, StoreSettings } from '../types';
import { HERO_IMAGE_URL } from '../data/seedCatalog';
import { db, formatTRY } from '../lib/firebase';

const COLD_CHAIN_IMAGE = '/src/assets/images/banner_cold_chain_1798115928316.jpg';
const WOMEN_PROJECT_IMAGE = '/src/assets/images/women_project_hero_1798229213709.jpg';

const SOURCING_REGIONS: {
  id: string;
  region: string;
  altitude: string;
  title: string;
  summary: string;
  category: ProductCategory;
  image: string;
  alt: string;
}[] = [
  {
    id: 'ikizdere-anzer',
    region: 'İkizdere & Anzer Yaylası',
    altitude: '2.100 m+ Rakım',
    title: 'Yayla Çiçek & Kestane Balları',
    summary:
      'Yüksek rakımlı endemik yayla florasından sezonunda hasat edilen ham, ısıl işlem görmemiş bal ve kahvaltılık reçel seçkisi.',
    category: 'Bal & Kahvaltılık',
    image: '/src/assets/images/gallery_honey_serving_1798116612082.jpg',
    alt: 'Rize Anzer yayla balı ve doğal kahvaltı sunumu',
  },
  {
    id: 'camlihemsin-yayla',
    region: 'Çamlıhemşin & Hemşin',
    altitude: 'Haftalık Taze Üretim',
    title: 'Yayık Tereyağı & Kolot Peyniri',
    summary:
      'Yayla otlarıyla beslenen ineklerin sütünden küçük aile işletmelerinde hazırlanan mıhlamalık kolot, tel peyniri ve köy tereyağı.',
    category: 'Peynir & Tereyağı',
    image: '/src/assets/images/gallery_dairy_breakfast_1798116611141.jpg',
    alt: 'Rize köy tereyağı ve yöresel peynir kahvaltı sofrası',
  },
  {
    id: 'findikli-pazar',
    region: 'Fındıklı & Pazar Bahçeleri',
    altitude: 'Mayıs İlk Sürgün',
    title: 'İlk Hasat & Organik Rize Çayı',
    summary:
      'Karadeniz sisi altında yavaş büyüyen mayıs sürgünü yapraklardan kıvrılarak hazırlanan siyah, yeşil ve beyaz çay seçkisi.',
    category: 'Rize Çayı',
    image: '/src/assets/images/gallery_tea_brewing_1798116611499.jpg',
    alt: 'Taze demlenmiş Rize ilk hasat çayı sunumu',
  },
  {
    id: 'cayeli-merkez',
    region: 'Çayeli & Rize Merkez',
    altitude: 'Coğrafi İşaretli El Emeği',
    title: 'Feretiko Dokuma & Bakır İşçiliği',
    summary:
      'Kara tezgâhlarda kenevir ipliğiyle dokunan Rize bezi, el dövmesi bakır mıhlama sahanları ve özenli yöresel hediye kutuları.',
    category: 'Hediyelik Eşya',
    image: '/src/assets/images/gallery_gift_artisan_1798116610606.jpg',
    alt: 'Rize bezi Feretiko ve el dövmesi bakır hediyelik ürünler',
  },
];

const COLD_CHAIN_STEPS = [
  {
    step: '01. Doğrudan Üreticiden Taze Alım',
    body: 'Bal, tereyağı, kolot peyniri ve çay çeşitleri depolarda bekletilmeden, anlaşmalı küçük aile işletmelerinden ve kadın kooperatiflerinden taze partiler hâlinde temin edilir.',
  },
  {
    step: '02. Buz Akülü Termal Paketleme',
    body: 'Soğuk zincir gerektiren tüm süt ve kahvaltılık ürünleri strafor destekli ısı yalıtımlı kutulara, gıda uyumlu buz aküleri ve sızdırmaz koruyucu ambalajla yerleştirilir.',
  },
  {
    step: '03. Hafta İçi Aynı Gün Kargo & Takip',
    body: 'Saat 12:00’ye kadar verilen siparişler aynı iş günü Rize’den yola çıkar. Üye olmadan bile size iletilen RZM takip koduyla kargonuzun her adımını canlı izleyebilirsiniz.',
  },
];

interface FaqItem {
  question: string;
  answer: string;
}

const DEFAULT_FAQS: FaqItem[] = [
  {
    question: 'Tereyağı ve peynirler yaz aylarında bozulmadan nasıl ulaşıyor?',
    answer:
      'Tüm süt ürünlerimiz yüksek yalıtımlı termal kutular ve gıdaya uygun buz aküleri ile soğuk zincir korunarak paketlenir. Hafta sonu kargoda beklemeyi önlemek için hassas gönderimler hafta içi sevkiyat planına göre çıkarılır.',
  },
  {
    question: 'Ürünler gerçekten Rize’den ve doğrudan üreticiden mi geliyor?',
    answer:
      'Evet. İkizdere, Çamlıhemşin, Hemşin, Çayeli, Pazar ve Fındıklı’daki aile işletmeleri ve kadın kooperatifleriyle doğrudan çalışıyor; tüm sevkiyatı Rize Merkez paketleme noktamızdan yapıyoruz.',
  },
  {
    question: 'Üye olmadan sipariş verebilir ve kargomu takip edebilir miyim?',
    answer:
      'Evet. Hızlı misafir siparişi oluşturabilirsiniz. Sipariş sonrasında üretilen RZM takip kodunuzla Sipariş Takip ekranından anlık kargo ve hazırlık durumunu görebilirsiniz.',
  },
  {
    question: 'Kargoda hasar veya soğuk zincir sorunu yaşarsam ne olur?',
    answer:
      'Teslimat sırasında kırık, akmış veya soğuk zinciri bozulmuş bir ürünle karşılaşırsanız 24 saat içinde destek ekibimize ulaşmanız yeterlidir; ücretsiz yeniden gönderim veya tam ücret iadesi sağlanır.',
  },
];

interface CmsAboutContent {
  title: string;
  subtitle: string;
  paragraphs: string[];
  updatedAtLabel?: string;
}

function parseFaqText(raw: string): FaqItem[] {
  const blocks = raw
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  const parsed: FaqItem[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length >= 2) {
      const q = lines[0].replace(/^soru\s*:\s*/i, '').trim();
      const a = lines
        .slice(1)
        .join(' ')
        .replace(/^cevap\s*:\s*/i, '')
        .trim();
      if (q && a) {
        parsed.push({ question: q, answer: a });
      }
    }
  }
  return parsed;
}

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
        className={`flex flex-col items-center justify-center bg-[#F1F5F9] dark:bg-[#242424] text-[#475569] dark:text-[#A3A3A3] p-6 text-center ${className}`}
      >
        <Store className="w-8 h-8 mb-2 text-[#EA580C] opacity-80" />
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

interface AboutViewProps {
  products: Product[];
  categories: CategoryRecord[];
  storeSettings: StoreSettings;
  onExplore: () => void;
  onSelectCategory: (category: 'Tümü' | ProductCategory) => void;
  onOpenAdvisor: () => void;
  onOpenWomenProject: () => void;
  onTrackOrder: () => void;
}

export function AboutView({
  products,
  categories,
  storeSettings,
  onExplore,
  onSelectCategory,
  onOpenAdvisor,
  onOpenWomenProject,
  onTrackOrder,
}: AboutViewProps) {
  const [cmsAbout, setCmsAbout] = useState<CmsAboutContent | null>(null);
  const [cmsFaqs, setCmsFaqs] = useState<FaqItem[] | null>(null);
  const [openFaqIndex, setOpenFaqIndex] = useState<number>(0);

  // One-time quota-efficient read of CMS-managed corporate pages (storePages/about & storePages/faq)
  useEffect(() => {
    let active = true;

    async function loadCmsContent() {
      try {
        const [aboutSnap, faqSnap] = await Promise.all([
          getDoc(doc(db, 'storePages', 'about')),
          getDoc(doc(db, 'storePages', 'faq')),
        ]);

        if (!active) return;

        if (aboutSnap.exists()) {
          const data = aboutSnap.data();
          if (data.published !== false && typeof data.content === 'string' && data.content.trim()) {
            const paragraphs = data.content
              .split(/\n{2,}/)
              .map((p: string) => p.trim())
              .filter(Boolean);
            const updatedAt =
              data.updatedAt && typeof data.updatedAt.toDate === 'function'
                ? (data.updatedAt.toDate() as Date).toLocaleDateString('tr-TR', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })
                : undefined;
            setCmsAbout({
              title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : '',
              subtitle:
                typeof data.subtitle === 'string' && data.subtitle.trim()
                  ? data.subtitle.trim()
                  : '',
              paragraphs,
              updatedAtLabel: updatedAt,
            });
          }
        }

        if (faqSnap.exists()) {
          const faqData = faqSnap.data();
          if (faqData.published !== false && typeof faqData.content === 'string') {
            const parsed = parseFaqText(faqData.content);
            if (parsed.length > 0) {
              setCmsFaqs(parsed);
            }
          }
        }
      } catch {
        // Silently retain curated defaults if Firestore is offline or document is absent
      }
    }

    void loadCmsContent();
    return () => {
      active = false;
    };
  }, []);

  const activeProductsCount = useMemo(
    () => products.filter((p) => p.active).length,
    [products],
  );

  const categoryNameSet = useMemo(
    () => new Set(categories.map((c) => c.name)),
    [categories],
  );

  const faqs = cmsFaqs && cmsFaqs.length > 0 ? cmsFaqs : DEFAULT_FAQS;

  const heroTitle = cmsAbout?.title || 'Yaylalardan sofranıza, emeğin saf hali.';
  const heroLead =
    cmsAbout?.subtitle ||
    'Kaçkar yaylalarından, yerel aile işletmelerinden ve girişimci kadın atölyelerinden doğrudan sofranıza.';
  const storyParagraphs =
    cmsAbout && cmsAbout.paragraphs.length > 0
      ? cmsAbout.paragraphs
      : [
          'Rizeden.net; İkizdere’nin yüksek çiçek balını, Çamlıhemşin yaylalarının yayık tereyağını, mıhlamalık kolot peynirini, mayıs sürgünü ilk hasat çayı ve el tezgâhlarında dokunan Rize bezini doğrudan üreticisinden sofranıza ulaştırmak için kuruldu.',
          'Soğuk zincir gerektiren süt ürünlerini buz akülü termal kutularda özenle paketliyor, hediye sepeti veya kahvaltı sofrası hazırlamak isteyenlere yapay zeka alışveriş danışmanımızla gerçek stoktan kişiselleştirilmiş seçkiler sunuyoruz.',
        ];

  const stats = [
    {
      value: `${activeProductsCount}+`,
      label: 'Yöresel Ürün',
      detail: `${categories.length} farklı Rize kategorisinde taze stok`,
    },
    {
      value: formatTRY(storeSettings.freeShippingThreshold),
      label: 'Üzeri Ücretsiz Kargo',
      detail: 'Türkiye’nin 81 iline korumalı teslimat',
    },
    {
      value: '12:00',
      label: 'Aynı Gün Kargo',
      detail: 'Hafta içi öğlene kadar verilen siparişlerde',
    },
    {
      value: '%100',
      label: 'Doğrudan Üretici',
      detail: 'Aracısız yayla işletmeleri ve kooperatifler',
    },
  ];

  function handleRegionClick(category: ProductCategory) {
    const target = categoryNameSet.has(category) ? category : 'Tümü';
    onSelectCategory(target);
  }

  return (
    <div className="max-w-[1280px] mx-auto px-5 md:px-10 py-6 md:py-10 space-y-12 md:space-y-16">
      {/* 1. Editorial Split Hero */}
      <section className="rounded-3xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] overflow-hidden shadow-[0_18px_44px_-28px_rgba(15,23,42,0.16)]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-7 sm:p-10 lg:p-12 flex flex-col justify-center space-y-6">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
              <span>Rizeden.net Hikâyemiz</span>
              <span aria-hidden="true" className="text-[#94A3B8]">
                ·
              </span>
              <span className="text-[#64748B] dark:text-[#A3A3A3]">
                Rize Merkez’den Doğrudan Gönderim
              </span>
            </div>

            <div className="space-y-4">
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-[-0.025em] text-[#0F172A] dark:text-[#F5F5F5] leading-[1.12]">
                {heroTitle}
              </h1>
              <p className="text-[15px] sm:text-base font-medium text-[#334155] dark:text-[#D4D4D4] leading-relaxed max-w-xl">
                {heroLead}
              </p>
              <div className="space-y-3 pt-1">
                {storyParagraphs.map((paragraph, index) => (
                  <p
                    key={index}
                    className="text-[14.5px] sm:text-[15px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed max-w-xl"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onExplore}
                className="btn-primary inline-flex items-center justify-center gap-2 px-6 py-3 text-sm whitespace-nowrap"
              >
                <span>Ürünleri İncele</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onOpenAdvisor}
                className="btn-secondary inline-flex items-center justify-center gap-2 px-5 py-3 text-sm whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>Alışveriş Danışmanına Sor</span>
              </button>
            </div>

            <p className="text-xs text-[#64748B] dark:text-[#A3A3A3] pt-1">
              Katkısız yayla üretimi · Buz akülü soğuk zincir · Kapıda ödeme ve kart güvencesi
              {cmsAbout?.updatedAtLabel ? ` · Güncelleme: ${cmsAbout.updatedAtLabel}` : ''}
            </p>
          </div>

          <div className="lg:col-span-6 relative min-h-[300px] sm:min-h-[380px] lg:min-h-[480px] bg-[#F1F5F9] dark:bg-[#242424]">
            <EditorialPhoto
              src={HERO_IMAGE_URL}
              alt="Rize çay bahçeleri ve yöresel kahvaltı sofrası"
              priority
              className="w-full h-full lg:h-full"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/40 to-transparent p-5 sm:p-6">
              <p className="text-xs font-medium text-white/95">
                Kaçkar etekleri, Rize · Yüksek yayla arıcılığı, ilk hasat çay ve geleneksel el emeği
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 4-Column Quantitative Proof Strip */}
      <section aria-label="Rizeden.net temel güvence ve kapsam değerleri">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] p-6 space-y-1.5"
            >
              <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#EA580C] dark:text-[#FB923C] tabular-nums">
                {stat.value}
              </p>
              <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                {stat.label}
              </p>
              <p className="text-xs text-[#64748B] dark:text-[#A3A3A3] leading-relaxed">
                {stat.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Rize Sourcing Regions Grid */}
      <section className="space-y-6" aria-labelledby="about-sourcing-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
              Tedarik Haritamız · Rize’nin Dört Bir Yanından
            </p>
            <h2
              id="about-sourcing-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F5F5F5]"
            >
              Her lezzetin kendi yaylası, her ürünün kendi ustası var.
            </h2>
          </div>
          <button
            type="button"
            onClick={onExplore}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#EA580C] dark:text-[#FB923C] hover:text-[#C2410C] transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <span>Tüm kataloğu gör</span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {SOURCING_REGIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleRegionClick(item.category)}
              className="group text-left rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:border-[#FDBA74] dark:hover:border-[#FB923C]/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
            >
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1F5F9] dark:bg-[#242424]">
                <EditorialPhoto
                  src={item.image}
                  alt={item.alt}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </div>
              <div className="p-5 flex flex-col flex-1 justify-between space-y-4">
                <div className="space-y-2">
                  <p className="text-xs text-[#64748B] dark:text-[#A3A3A3]">
                    <span>{item.region}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{item.altitude}</span>
                  </p>
                  <h3 className="font-display text-base font-semibold text-[#0F172A] dark:text-[#F5F5F5] group-hover:text-[#EA580C] dark:group-hover:text-[#FB923C] transition-colors">
                    {item.title}
                  </h3>
                  <p className="text-[13px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                    {item.summary}
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EA580C] dark:text-[#FB923C]">
                  <span>{item.category} seçkisine git</span>
                  <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 4. Cold Chain & Freshness Quality Process */}
      <section
        className="rounded-3xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] overflow-hidden"
        aria-labelledby="about-coldchain-heading"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 relative min-h-[260px] sm:min-h-[320px] bg-[#F1F5F9] dark:bg-[#242424]">
            <EditorialPhoto
              src={COLD_CHAIN_IMAGE}
              alt="Buz akülü ve termal kutulu soğuk zincir paketleme süreci"
              className="w-full h-full"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/35 to-transparent p-5">
              <p className="text-xs font-medium text-white/95 inline-flex items-center gap-2">
                <Snowflake className="w-3.5 h-3.5 text-[#FDBA74] shrink-0" />
                <span>Isı yalıtımlı termal koli ve gıda uyumlu buz aküsü</span>
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 p-7 sm:p-10 space-y-7 flex flex-col justify-center">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
                Soğuk Zincir & Tazelik Standardımız
              </p>
              <h2
                id="about-coldchain-heading"
                className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F5F5F5]"
              >
                Rize’deki tazeliğini kapınıza kadar koruyoruz.
              </h2>
            </div>

            <div className="divide-y divide-[#E2E8F0] dark:divide-[#2E2E2E]">
              {COLD_CHAIN_STEPS.map((item) => (
                <div key={item.step} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                    {item.step}
                  </h3>
                  <p className="text-[13.5px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                    {item.body}
                  </p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => handleRegionClick('Peynir & Tereyağı')}
                className="btn-outline-accent inline-flex items-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap"
              >
                <Truck className="w-3.5 h-3.5 shrink-0" />
                <span>Peynir & Tereyağı Seçkisi</span>
              </button>
              <button
                type="button"
                onClick={onTrackOrder}
                className="btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap"
              >
                <Package className="w-3.5 h-3.5 shrink-0" />
                <span>Sipariş Takip Et</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Women Entrepreneurs Project Bridge Band */}
      <section
        className="rounded-3xl border border-[#FECDD3]/90 dark:border-[#3F292E] bg-gradient-to-br from-[#FFF8F6] via-[#FFFFFF] to-[#FFF1F2]/75 dark:from-[#1B1618] dark:via-[#1C1C1C] dark:to-[#22161A] overflow-hidden"
        aria-labelledby="about-women-heading"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center space-y-4">
            <p className="inline-flex items-center gap-2 text-xs font-semibold text-[#BE123C] dark:text-[#FDA4AF]">
              <HandHeart className="w-4 h-4 shrink-0" />
              <span>Kadın Emeği Destek Projesi · Doğrudan Peşin Alım</span>
            </p>
            <h2
              id="about-women-heading"
              className="font-display text-2xl sm:text-3xl font-bold text-[#0F172A] dark:text-[#F5F5F5]"
            >
              Rize’deki girişimci kadınların emeğini doğrudan satın alıyoruz.
            </h2>
            <p className="text-[14.5px] text-[#475569] dark:text-[#CBD5E1] leading-relaxed max-w-2xl">
              El dokuma Feretiko tezgâhlarından ev yapımı yayla reçellerine, Laz böreğinden organik
              çay bahçelerine kadar bölgedeki kadın üreticilerin ürünlerini konsinye bekletmeden
              alıyor, tüm paketleme ve soğuk zincir lojistiğini Rizeden.net olarak üstleniyoruz.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onOpenWomenProject}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-gradient-to-b from-[#E11D48] to-[#BE123C] shadow-[0_8px_18px_-6px_rgba(190,18,60,0.45)] hover:brightness-105 transition-all cursor-pointer whitespace-nowrap"
              >
                <span>Kadın Emeği Projesini Keşfet</span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[240px] bg-[#FFF1F2] dark:bg-[#241B1E]">
            <EditorialPhoto
              src={WOMEN_PROJECT_IMAGE}
              alt="Rize’de yöresel üretim yapan girişimci kadınlar"
              className="w-full h-full"
            />
          </div>
        </div>
      </section>

      {/* 6. Interactive FAQ Accordion + Contact & Store Dispatch Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 md:gap-8 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
              Merak Edilenler
            </p>
            <h2 className="font-display text-2xl font-bold text-[#0F172A] dark:text-[#F5F5F5]">
              Sıkça Sorulan Sorular
            </h2>
          </div>

          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] divide-y divide-[#E2E8F0] dark:divide-[#2E2E2E] overflow-hidden">
            {faqs.map((faq, idx) => {
              const isOpen = openFaqIndex === idx;
              return (
                <div key={faq.question}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqIndex(isOpen ? -1 : idx)}
                    className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left hover:bg-[#F8FAFC] dark:hover:bg-[#262626] transition-colors cursor-pointer"
                  >
                    <span className="text-sm font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                      {faq.question}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-[#64748B] shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#EA580C]' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-[13.5px] text-[#475569] dark:text-[#A3A3A3] leading-relaxed">
                      {faq.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <aside className="lg:col-span-5 rounded-2xl border border-[#E2E8F0] dark:border-[#2E2E2E] bg-[#FFFFFF] dark:bg-[#1C1C1C] p-6 sm:p-7 space-y-5">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#EA580C] dark:text-[#FB923C]">
              Rize Merkez Sevkiyat & Destek
            </p>
            <h2 className="font-display text-xl font-bold text-[#0F172A] dark:text-[#F5F5F5]">
              Bize Ulaşın
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#A3A3A3] leading-relaxed">
              Toptan hediye sepeti, kurumsal gönderim veya ürün seçimi hakkında ekibimizle doğrudan
              iletişime geçebilirsiniz.
            </p>
          </div>

          <div className="space-y-3.5 text-sm text-[#334155] dark:text-[#D4D4D4] border-t border-[#E2E8F0] dark:border-[#2E2E2E] pt-4">
            <div className="flex items-start gap-3">
              <MapPin className="w-4 h-4 text-[#EA580C] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                  Paketleme & Sevkiyat Noktası
                </p>
                <p className="text-xs text-[#475569] dark:text-[#A3A3A3] mt-0.5">
                  {storeSettings.contactAddress || 'Merkez Mahallesi, Atatürk Caddesi No:53, Rize'}
                </p>
              </div>
            </div>

            {storeSettings.contactPhone && (
              <div className="flex items-start gap-3">
                <Phone className="w-4 h-4 text-[#EA580C] mt-0.5 shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                    Müşteri Destek Hattı
                  </p>
                  <a
                    href={`tel:${storeSettings.contactPhone.replace(/[^+\d]/g, '')}`}
                    className="text-xs text-[#475569] dark:text-[#A3A3A3] hover:text-[#EA580C] transition-colors mt-0.5 inline-block tabular-nums"
                  >
                    {storeSettings.contactPhone}
                  </a>
                </div>
              </div>
            )}

            <div className="flex items-start gap-3">
              <Mail className="w-4 h-4 text-[#EA580C] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                  E-Posta
                </p>
                <a
                  href={`mailto:${storeSettings.contactEmail || 'destek@rizeden.net'}`}
                  className="text-xs text-[#475569] dark:text-[#A3A3A3] hover:text-[#EA580C] transition-colors mt-0.5 inline-block"
                >
                  {storeSettings.contactEmail || 'destek@rizeden.net'}
                </a>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <Clock className="w-4 h-4 text-[#EA580C] mt-0.5 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-[#0F172A] dark:text-[#F5F5F5]">
                  Çalışma Saatleri
                </p>
                <p className="text-xs text-[#475569] dark:text-[#A3A3A3] mt-0.5">
                  Hafta içi 09:00 – 18:00 · Cumartesi 09:30 – 14:00
                </p>
              </div>
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] dark:border-[#2E2E2E] pt-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAdvisor}
              className="btn-primary flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Hediye Sepeti Önerisi Al</span>
            </button>
            <button
              type="button"
              onClick={onExplore}
              className="btn-secondary inline-flex items-center justify-center px-4 py-2.5 text-xs whitespace-nowrap"
            >
              <span>Mağazaya Git</span>
            </button>
          </div>
        </aside>
      </section>
    </div>
  );
}
