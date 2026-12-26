import type { Product, ProductCategory, UserProfile } from '../types';

export interface SavedAddress {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  city: string;
  district: string;
  address: string;
  postalCode: string;
  isDefault: boolean;
}

export interface SupportRequest {
  id: string;
  topic: string;
  subject: string;
  message: string;
  createdAt: string;
  status: 'Yanıt Bekliyor' | 'İnceleniyor';
}

export interface ProductReview {
  id: string;
  productId: string;
  productTitle: string;
  authorName: string;
  city?: string;
  rating: number;
  dateLabel: string;
  comment: string;
  helpfulCount: number;
  variant?: string;
  isDemo?: boolean;
  userId?: string;
}

export interface CouponOffer {
  id: string;
  code: string;
  title: string;
  description: string;
  minCart: string;
  expiresLabel: string;
  category?: 'Tümü' | ProductCategory;
}

export const TURKEY_CITIES = [
  'Adana', 'Ankara', 'Antalya', 'Aydın', 'Balıkesir', 'Bursa', 'Çanakkale', 'Denizli',
  'Diyarbakır', 'Edirne', 'Eskişehir', 'Gaziantep', 'Hatay', 'İstanbul', 'İzmir',
  'Kayseri', 'Kocaeli', 'Konya', 'Malatya', 'Manisa', 'Mersin', 'Muğla', 'Ordu',
  'Rize', 'Sakarya', 'Samsun', 'Şanlıurfa', 'Tekirdağ', 'Trabzon', 'Van',
];

export const ACCOUNT_COUPONS: CouponOffer[] = [
  {
    id: 'cpn-rize100',
    code: 'RIZE100',
    title: '₺100 Hoş Geldiniz İndirimi',
    description: 'Tüm yöresel ürünlerde geçerli ilk sipariş avantajı.',
    minCart: 'Alt limit: ₺1.000',
    expiresLabel: '31 Ocak 2027',
    category: 'Tümü',
  },
  {
    id: 'cpn-kahvalti150',
    code: 'KAHVALTI150',
    title: '₺150 Kahvaltılık Sepeti Fırsatı',
    description: 'Bal, peynir ve yayık tereyağı alışverişlerinde geçerlidir.',
    minCart: 'Alt limit: ₺1.500',
    expiresLabel: '15 Şubat 2027',
    category: 'Bal & Kahvaltılık',
  },
  {
    id: 'cpn-cay75',
    code: 'CAYKEYFI75',
    title: '₺75 Rize Çayı Kuponu',
    description: 'İlk hasat siyah çay ve yeşil çay çeşitlerinde kullanılır.',
    minCart: 'Alt limit: ₺600',
    expiresLabel: '28 Şubat 2027',
    category: 'Rize Çayı',
  },
];

const ADDRESSES_KEY_PREFIX = 'rizemarket_addresses_v1_';
const SUPPORT_KEY_PREFIX = 'rizemarket_support_v1_';
const USER_REVIEWS_KEY = 'rizemarket_user_reviews_v1';
const HELPFUL_KEY = 'rizemarket_helpful_reviews_v1';

export function loadSavedAddresses(uid: string, profile?: UserProfile | null): SavedAddress[] {
  try {
    const raw = window.localStorage.getItem(`${ADDRESSES_KEY_PREFIX}${uid}`);
    if (raw) {
      const parsed = JSON.parse(raw) as SavedAddress[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return ensureSingleDefault(parsed);
      }
    }
  } catch {
    // ignore storage errors
  }

  if (profile && (profile.address || profile.fullName || profile.phone)) {
    return [
      {
        id: 'addr-default-profile',
        label: 'Ev',
        fullName: profile.fullName || '',
        phone: profile.phone || '',
        city: profile.city || 'İstanbul',
        district: '',
        address: profile.address || '',
        postalCode: profile.postalCode || '',
        isDefault: true,
      },
    ];
  }
  return [];
}

export function ensureSingleDefault(list: SavedAddress[]): SavedAddress[] {
  if (list.length === 0) return list;
  const hasDefault = list.some((a) => a.isDefault);
  if (!hasDefault) {
    return list.map((a, idx) => ({ ...a, isDefault: idx === 0 }));
  }
  let seen = false;
  return list.map((a) => {
    if (a.isDefault && !seen) {
      seen = true;
      return a;
    }
    return { ...a, isDefault: false };
  });
}

export function saveSavedAddresses(uid: string, addresses: SavedAddress[]) {
  try {
    window.localStorage.setItem(
      `${ADDRESSES_KEY_PREFIX}${uid}`,
      JSON.stringify(ensureSingleDefault(addresses)),
    );
  } catch {
    // ignore storage errors
  }
}

export function loadSupportRequests(uid: string): SupportRequest[] {
  try {
    const raw = window.localStorage.getItem(`${SUPPORT_KEY_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SupportRequest[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSupportRequests(uid: string, list: SupportRequest[]) {
  try {
    window.localStorage.setItem(`${SUPPORT_KEY_PREFIX}${uid}`, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadUserReviews(): ProductReview[] {
  try {
    const raw = window.localStorage.getItem(USER_REVIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ProductReview[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveUserReviews(list: ProductReview[]) {
  try {
    window.localStorage.setItem(USER_REVIEWS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function loadHelpfulIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(HELPFUL_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as string[];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function saveHelpfulIds(set: Set<string>) {
  try {
    window.localStorage.setItem(HELPFUL_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage errors
  }
}

// Deterministic hash so every product shows a stable, varied set of realistic Turkish sample reviews
function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

export interface ReviewTemplate {
  author: string;
  city: string;
  rating: number;
  date: string;
  text: string;
  helpful: number;
}

export const DEMO_TEMPLATES_BY_CATEGORY: Record<ProductCategory, ReviewTemplate[]> = {
  'Bal & Kahvaltılık': [
    {
      author: 'Murat D.',
      city: 'İstanbul',
      rating: 5,
      date: '14 Aralık 2026',
      text: 'Kavanoz çok sağlam paketlenmişti, hiç akma sızma olmadan geldi. Kıvamı ve kokusu tam beklediğim gibi, sabah kahvaltısında kaşık kaşık gidiyor.',
      helpful: 11,
    },
    {
      author: 'Ayşe Y.',
      city: 'Ankara',
      rating: 5,
      date: '8 Aralık 2026',
      text: 'Ailem Rize kökenli olduğu için tadına aşinayım, gerçekten katkısız ve aroması çok yoğun. Bitince tekrar sipariş vereceğim, teşekkürler.',
      helpful: 7,
    },
    {
      author: 'Serkan K.',
      city: 'İzmir',
      rating: 4,
      date: '29 Kasım 2026',
      text: 'Lezzeti şahane, özellikle taze köy ekmeğiyle harika oluyor. Kargodan bir gün geç teslim aldım ama paketleme özenli olduğu için sorunsuz ulaştı.',
      helpful: 4,
    },
    {
      author: 'Zeynep T.',
      city: 'Bursa',
      rating: 5,
      date: '21 Kasım 2026',
      text: 'Hem kendimize hem anneme aldım. Cam kavanoz korunaklı kutuda geliyor, tadında ağır bir şeker tadı yok, gayet dengeli ve doğal.',
      helpful: 6,
    },
    {
      author: 'Emre A.',
      city: 'Antalya',
      rating: 5,
      date: '11 Kasım 2026',
      text: 'Daha önce farklı yerlerden denemiştim ama bu kadar temiz ve yoğun aromalısına denk gelmemiştim. Emeği geçenlere teşekkürler.',
      helpful: 9,
    },
    {
      author: 'Hatice B.',
      city: 'Kocaeli',
      rating: 5,
      date: '3 Kasım 2026',
      text: 'Paketleme gerçekten güven veriyor, açar açmaz yayla kokusu geliyor. Kahvaltı soframızın favorisi oldu.',
      helpful: 5,
    },
  ],
  'Peynir & Tereyağı': [
    {
      author: 'Kaan S.',
      city: 'İstanbul',
      rating: 5,
      date: '16 Aralık 2026',
      text: 'İstanbul’a buz akülü termal kutuda buz gibi geldi, tazeliği hiç bozulmamış. Mıhlama yaptık, uzaması ve tadı efsane oldu.',
      helpful: 14,
    },
    {
      author: 'Selin Ç.',
      city: 'Ankara',
      rating: 5,
      date: '10 Aralık 2026',
      text: 'Kokusu ve rengi gerçek yayla ürünü olduğunu hemen belli ediyor. Soğuk zincir paketleme için ayrıca teşekkür ederim.',
      helpful: 8,
    },
    {
      author: 'İbrahim Ö.',
      city: 'Eskişehir',
      rating: 5,
      date: '2 Aralık 2026',
      text: 'Kahvaltıda sade denedik, ardından kuymakta kullandık. Tuzu tam kararında, mideyi hiç rahatsız etmiyor.',
      helpful: 6,
    },
    {
      author: 'Fatma G.',
      city: 'İzmir',
      rating: 4,
      date: '24 Kasım 2026',
      text: 'Tadı çok güzel, taze hazırlanıp gönderildiği belli. Biraz daha büyük gramajlı paket seçeneği olsa hemen alırdım.',
      helpful: 3,
    },
    {
      author: 'Burak E.',
      city: 'Sakarya',
      rating: 5,
      date: '15 Kasım 2026',
      text: 'Süt ürünlerini internetten almaya çekiniyordum ama paketleme beni fazlasıyla şaşırttı. Koli içi hâlâ soğuktu, lezzet 10 numara.',
      helpful: 10,
    },
    {
      author: 'Deniz R.',
      city: 'Bursa',
      rating: 5,
      date: '5 Kasım 2026',
      text: 'Üçüncü siparişim, her seferinde aynı tazelik ve kıvamda geliyor. Güvenilir satıcı.',
      helpful: 5,
    },
  ],
  'Rize Çayı': [
    {
      author: 'Halil İbrahim T.',
      city: 'Ankara',
      rating: 5,
      date: '17 Aralık 2026',
      text: 'Dem rengi parlak ve berrak, kesinlikle bulanıklaşma ya da acılaşma yapmıyor. Misafirlerim hangi çay olduğunu sordu.',
      helpful: 12,
    },
    {
      author: 'Merve N.',
      city: 'İstanbul',
      rating: 5,
      date: '9 Aralık 2026',
      text: 'Toz oranı neredeyse yok, yapraklar iri ve taze. Sabah demliği açtığınızda buram buram taze çay kokusu yayılıyor.',
      helpful: 8,
    },
    {
      author: 'Oğuzhan P.',
      city: 'Samsun',
      rating: 5,
      date: '30 Kasım 2026',
      text: 'Yıllardır Rize çayı içerim, ilk hasat kalitesini hemen anlıyorsunuz. 20 dakika demde kalsa bile tadı bozulmuyor.',
      helpful: 7,
    },
    {
      author: 'Seda K.',
      city: 'İzmir',
      rating: 4,
      date: '20 Kasım 2026',
      text: 'İçimi çok yumuşak ve keyifli. Paket ağzı kilitli olduğu için kokusu uzun süre taze kalıyor.',
      helpful: 4,
    },
    {
      author: 'Yusuf M.',
      city: 'Konya',
      rating: 5,
      date: '12 Kasım 2026',
      text: 'Kargo ertesi gün elime ulaştı. Ofis için tekrar toplu sipariş vermeyi düşünüyoruz.',
      helpful: 6,
    },
    {
      author: 'Elif V.',
      city: 'Kayseri',
      rating: 5,
      date: '2 Kasım 2026',
      text: 'Akşam çay keyfimiz değişti, hiç burukluk yapmıyor. Emeği geçenlere teşekkürler.',
      helpful: 5,
    },
  ],
  'Hediyelik Eşya': [
    {
      author: 'Gülşah D.',
      city: 'İstanbul',
      rating: 5,
      date: '15 Aralık 2026',
      text: 'Hediye olarak aldım, kutusu ve sunumu çok şık hazırlanmış. İşçiliği görsellerdekiyle birebir aynı, hatta elde daha güzel duruyor.',
      helpful: 9,
    },
    {
      author: 'Ahmet C.',
      city: 'Muğla',
      rating: 5,
      date: '7 Aralık 2026',
      text: 'Kalitesi ve dokusu gerçekten özenli. Korumalı ambalajla sapasağlam ulaştı, hediye ettiğim arkadaşım çok beğendi.',
      helpful: 6,
    },
    {
      author: 'Ece H.',
      city: 'Ankara',
      rating: 5,
      date: '28 Kasım 2026',
      text: 'Soframızda çok güzel durdu, yöresel havası harika. Paketleme için teşekkürler.',
      helpful: 5,
    },
    {
      author: 'Onur B.',
      city: 'Adana',
      rating: 4,
      date: '19 Kasım 2026',
      text: 'El emeği olduğu belli, küçük detaylar çok güzel. Kargo süreci de oldukça hızlıydı.',
      helpful: 3,
    },
    {
      author: 'Melis Ş.',
      city: 'İzmir',
      rating: 5,
      date: '10 Kasım 2026',
      text: 'Yılbaşı hediyesi için şimdiden sipariş verdim. Kutu içinde hiç hasar almadan geldi, tavsiye ederim.',
      helpful: 7,
    },
    {
      author: 'Tarik F.',
      city: 'Gaziantep',
      rating: 5,
      date: '1 Kasım 2026',
      text: 'Beklediğimden daha kaliteli çıktı. Hem hediyelik hem ev kullanımı için gönül rahatlığıyla alınabilir.',
      helpful: 4,
    },
  ],
  'Taze Meyve': [
    {
      author: 'Cemil Ö.',
      city: 'İstanbul',
      rating: 5,
      date: '19 Aralık 2026',
      text: 'Kasa elime ulaştığında yaprakları hâlâ yemyeşildi, tek bir ezik bile yoktu. Kokusu ve tadı markettekilerle kıyaslanmaz bile.',
      helpful: 13,
    },
    {
      author: 'Nalan B.',
      city: 'Ankara',
      rating: 5,
      date: '13 Aralık 2026',
      text: 'Çocuklar bayıldı, dalından koparılıp geldiği belli. Havalandırmalı kutu gerçekten çok başarılı olmuş, tekrar sipariş vereceğim.',
      helpful: 9,
    },
    {
      author: 'Volkan A.',
      city: 'İzmir',
      rating: 5,
      date: '6 Aralık 2026',
      text: 'Rize’nin meyvesini İstanbul-İzmir gibi şehirlerde bu kadar taze bulmak çok zor. Mumsuz ve doğal olması içimizi rahatlattı.',
      helpful: 7,
    },
    {
      author: 'Pınar S.',
      city: 'Bursa',
      rating: 4,
      date: '27 Kasım 2026',
      text: 'Tadı çok lezzetli ve sulu. Birkaç tanesi hafif sertti ama iki gün oda sıcaklığında bekleyince tam kıvamına geldi.',
      helpful: 4,
    },
    {
      author: 'Hakan E.',
      city: 'Kocaeli',
      rating: 5,
      date: '18 Kasım 2026',
      text: 'Özenli paketleme sayesinde sapasağlam geldi. Bahçe hasadı olduğu ilk lokmada anlaşılıyor.',
      helpful: 6,
    },
  ],
  'Rizespor': [
    {
      author: 'Furkan Y.',
      city: 'İstanbul',
      rating: 5,
      date: '20 Aralık 2026',
      text: 'Yeşil-mavi renkleri canlı ve kaliteli, dokusu yumuşacık. Maç günlerinde yanımızdan ayırmıyoruz, hızlı kargo için teşekkürler.',
      helpful: 11,
    },
    {
      author: 'Eren K.',
      city: 'Rize',
      rating: 5,
      date: '14 Aralık 2026',
      text: 'Rizesporlu arkadaşıma doğum günü hediyesi olarak aldım, kutusu ve işçiliği gerçekten çok şık. Severek kullanıyor.',
      helpful: 8,
    },
    {
      author: 'Sinem D.',
      city: 'Ankara',
      rating: 5,
      date: '5 Aralık 2026',
      text: 'Kargoda zarar görmeden özenle paketlenmiş geldi. Renkleri fotoğraftaki gibi net ve kaliteli duruyor.',
      helpful: 5,
    },
    {
      author: 'Alper T.',
      city: 'Samsun',
      rating: 4,
      date: '25 Kasım 2026',
      text: 'Malzeme kalitesi beklentimin üzerinde, taraftar aksesuarı arayanlara kesinlikle öneririm.',
      helpful: 4,
    },
    {
      author: 'Mertcan G.',
      city: 'Bursa',
      rating: 5,
      date: '16 Kasım 2026',
      text: 'Hem kendime hem kardeşime aldım. Yeşil-mavi detaylar çok şık, teşekkürler Rizeden.net.',
      helpful: 6,
    },
  ],
  'Yöresel Tatlı & Fırın': [
    {
      author: 'Büşra M.',
      city: 'İstanbul',
      rating: 5,
      date: '18 Aralık 2026',
      text: 'Taptaze ulaştı, sanki Rize’de fırından yeni çıkmış gibiydi. Akşam Rize çayıyla birlikte ailece bayıldık.',
      helpful: 10,
    },
    {
      author: 'Kemal H.',
      city: 'Ankara',
      rating: 5,
      date: '11 Aralık 2026',
      text: 'Kıvamı ve lezzeti tam usulüne uygun, hiç ağır değil. Korumalı kutuda dağılmadan elimize geçti.',
      helpful: 7,
    },
    {
      author: 'Derya L.',
      city: 'İzmir',
      rating: 5,
      date: '3 Aralık 2026',
      text: 'Memleket hasretini giderdi resmen. Misafirlerime ikram ettim, herkes nereden aldığımı sordu.',
      helpful: 6,
    },
    {
      author: 'Cihan P.',
      city: 'Eskişehir',
      rating: 4,
      date: '22 Kasım 2026',
      text: 'Çok lezzetli ve doğal malzemeyle yapıldığı belli. Fırında hafif ısıtınca harika oluyor.',
      helpful: 3,
    },
  ],
  'Yöresel Kiler & Turşu': [
    {
      author: 'Gülay A.',
      city: 'İstanbul',
      rating: 5,
      date: '17 Aralık 2026',
      text: 'Tam aradığım yöresel lezzet, kilerimizden eksik etmiyoruz artık. Kavanoz ve paketleme çok sağlamdı, hiç sızma olmamış.',
      helpful: 9,
    },
    {
      author: 'Mustafa N.',
      city: 'Ankara',
      rating: 5,
      date: '9 Aralık 2026',
      text: 'Pişimi ve aroması harika, köy tereyağıyla yapınca Çayeli lokantalarını aratmıyor. Kesinlikle tavsiye ederim.',
      helpful: 8,
    },
    {
      author: 'Aylin R.',
      city: 'Bursa',
      rating: 5,
      date: '1 Aralık 2026',
      text: 'Doğal ve katkısız olduğu kokusundan hemen anlaşılıyor. Kargo ertesi gün kapımdaydı.',
      helpful: 5,
    },
    {
      author: 'Recep V.',
      city: 'Antalya',
      rating: 5,
      date: '19 Kasım 2026',
      text: 'İkinci kez sipariş veriyorum, kalite hiç değişmedi. Emeği geçen üreticilere teşekkürler.',
      helpful: 6,
    },
  ],
};

export function getDemoReviewsForProduct(product: Product): ProductReview[] {
  const pool = DEMO_TEMPLATES_BY_CATEGORY[product.category] || DEMO_TEMPLATES_BY_CATEGORY['Hediyelik Eşya'];
  const seed = hashString(product.id);
  const count = 4 + (seed % 3); // 4, 5, or 6 natural reviews per product
  const results: ProductReview[] = [];

  for (let i = 0; i < count; i += 1) {
    const idx = (seed + i * 5) % pool.length;
    const tpl = pool[idx];
    const variant =
      product.variants.length > 0
        ? product.variants[(seed + i) % product.variants.length]
        : undefined;
    results.push({
      id: `demo-${product.id}-${i}`,
      productId: product.id,
      productTitle: product.title,
      authorName: tpl.author,
      city: tpl.city,
      rating: tpl.rating,
      dateLabel: tpl.date,
      comment: tpl.text,
      helpfulCount: tpl.helpful + ((seed + i) % 5),
      variant,
      isDemo: true,
    });
  }
  return results;
}
