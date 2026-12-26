import type {
  AdminRole,
  AdminSection,
  CategoryIconKey,
  CmsPageKey,
  CouponDiscountType,
  InvoiceType,
  OrderSource,
  PaymentMethod,
  PaymentStatus,
  ProductCategory,
  ReturnStatus,
  SupportTicketStatus,
  WomenProducerApplicationStatus,
  WomenProducerCategory,
  WomenProducerScale,
} from '../types';

// Exact limits synchronized with firebase-blueprint.json & firestore.rules
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_SKU_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_COUPON_CODE_REGEX = /^[A-Z0-9_-]+$/;
export const TRACKING_CODE_REGEX = /^RZM-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const CATEGORY_LIMITS = {
  nameMin: 2,
  nameMax: 60,
  subtitleMax: 140,
  sortOrderMin: 0,
  sortOrderMax: 1000,
} as const;

export const VALID_CATEGORY_ICONS: CategoryIconKey[] = [
  'droplet',
  'milk',
  'leaf',
  'apple',
  'flag',
  'croissant',
  'wheat',
  'gift',
  'tag',
  'coffee',
  'package',
  'sparkles',
];

export const VALID_ADMIN_ROLES: AdminRole[] = ['super_admin', 'orders', 'catalog', 'editor'];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Tam Yönetici',
  orders: 'Sipariş Sorumlusu',
  catalog: 'Katalog Yöneticisi',
  editor: 'İçerik Editörü',
};

export const ADMIN_ROLE_DESCRIPTIONS: Record<AdminRole, string> = {
  super_admin: 'Tüm modüller, yönetici rolleri, sistem ayarları ve silme yetkileri',
  orders: 'Siparişler, iadeler (RMA), kargo, müşteri CRM ve destek talepleri',
  catalog: 'Ürünler, kategoriler, stok hareketleri, kuponlar ve kadın emeği başvuruları',
  editor: 'Yorumlar, vitrin ayarları, kurumsal sayfalar (CMS), SEO ve AI analiz',
};

const ROLE_ALLOWED_SECTIONS: Record<AdminRole, AdminSection[]> = {
  super_admin: [
    'overview',
    'orders',
    'returns',
    'products',
    'product-analytics',
    'categories',
    'editor',
    'inventory',
    'coupons',
    'reviews',
    'support',
    'women-applications',
    'customers',
    'cms-pages',
    'storefront-settings',
    'seo',
    'insights',
    'audit-logs',
    'error-logs',
    'settings',
  ],
  orders: ['overview', 'orders', 'returns', 'support', 'customers', 'audit-logs'],
  catalog: [
    'overview',
    'products',
    'product-analytics',
    'categories',
    'editor',
    'inventory',
    'coupons',
    'women-applications',
    'audit-logs',
  ],
  editor: [
    'overview',
    'product-analytics',
    'reviews',
    'cms-pages',
    'storefront-settings',
    'seo',
    'insights',
    'audit-logs',
  ],
};

export function canAccessAdminSection(role: AdminRole, section: AdminSection): boolean {
  return ROLE_ALLOWED_SECTIONS[role]?.includes(section) ?? false;
}

export const PAYMENT_STATUSES: PaymentStatus[] = [
  'Ödeme Bekliyor',
  'Ödendi',
  'İade Edildi',
  'Kısmi İade',
];

export const RETURN_STATUSES: ReturnStatus[] = [
  'Yok',
  'İade Talep Edildi',
  'İnceleniyor',
  'İade Onaylandı',
  'İade Tamamlandı',
  'Reddedildi',
];

export const ORDER_SOURCES: Array<{ value: OrderSource; label: string }> = [
  { value: 'web', label: 'Web Mağaza' },
  { value: 'phone', label: 'Telefon' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'manual', label: 'Manuel Giriş' },
];

export const INVOICE_TYPES: InvoiceType[] = ['Bireysel', 'Kurumsal'];

export const TAX_RATES = [1, 10, 20] as const;

export const CUSTOMER_TAGS = ['VIP', 'Düzenli', 'Toptan', 'Kurumsal', 'Dikkat'] as const;

export const CMS_PAGE_META: Record<CmsPageKey, { label: string; description: string }> = {
  about: {
    label: 'Hikâyemiz',
    description: 'Marka hikâyesi, Rize üretici ağı ve kalite yaklaşımı',
  },
  'distance-sales': {
    label: 'Mesafeli Satış Sözleşmesi',
    description: '6502 sayılı kanun kapsamında mesafeli satış koşulları',
  },
  'returns-policy': {
    label: 'İade & İptal Koşulları',
    description: 'Gıda ve yöresel ürünlerde iade, değişim ve kargo hasar prosedürü',
  },
  kvkk: {
    label: 'KVKK Aydınlatma Metni',
    description: 'Kişisel verilerin korunması ve işlenmesi politikası',
  },
  faq: {
    label: 'Sıkça Sorulan Sorular',
    description: 'Soğuk zincir, kargo süresi, ödeme ve saklama rehberi',
  },
};

export const SUPPORT_TICKET_STATUSES: SupportTicketStatus[] = [
  'Yanıt Bekliyor',
  'İnceleniyor',
  'Yanıtlandı',
  'Kapatıldı',
];

export const SHIPPING_CARRIERS = [
  'Yurtiçi Kargo',
  'Aras Kargo',
  'MNG Kargo',
  'Sürat Kargo',
  'PTT Kargo',
  'HepsiJet',
  'Özel Soğuk Zincir',
] as const;

export const PRODUCT_LIMITS = {
  titleMin: 2,
  titleMax: 120,
  skuMin: 2,
  skuMax: 40,
  barcodeMax: 40,
  seoTitleMax: 120,
  seoDescriptionMax: 240,
  descriptionMin: 10,
  descriptionMax: 1500,
  materialMin: 2,
  materialMax: 200,
  dimensionsMin: 2,
  dimensionsMax: 120,
  imageUrlMax: 300,
  svgVariantMax: 40,
  badgeMax: 40,
  maxVariants: 8,
  variantItemMax: 60,
  maxPrice: 10000000,
  maxStock: 100000,
  maxWeightGrams: 1000000,
} as const;

export const ORDER_LIMITS = {
  customerNameMin: 2,
  customerNameMax: 120,
  customerPhoneMin: 7,
  customerPhoneMax: 30,
  shippingAddressMin: 10,
  shippingAddressMax: 300,
  shippingCityMin: 2,
  shippingCityMax: 60,
  postalCodeMin: 3,
  postalCodeMax: 16,
  maxQuantityPerItem: 50,
  noteMax: 500,
  carrierMax: 60,
  trackingNumberMax: 80,
  trackingUrlMax: 300,
  estimatedDeliveryMax: 60,
  cancelReasonMax: 300,
  returnReasonMax: 300,
  invoiceTitleMax: 160,
  invoiceTaxNumberMax: 20,
  invoiceTaxOfficeMax: 80,
  invoiceNumberMax: 40,
} as const;

export const COUPON_LIMITS = {
  codeMin: 3,
  codeMax: 32,
  titleMin: 2,
  titleMax: 100,
  descriptionMax: 240,
  expiresLabelMax: 40,
  maxFixedDiscount: 100000,
  maxUsageLimit: 1000000,
} as const;

export const VALID_CATEGORIES: ProductCategory[] = [
  'Bal & Kahvaltılık',
  'Peynir & Tereyağı',
  'Rize Çayı',
  'Taze Meyve',
  'Rizespor',
  'Yöresel Tatlı & Fırın',
  'Yöresel Kiler & Turşu',
  'Hediyelik Eşya',
];
export const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Kapıda Ödeme', 'Kredi Kartı'];

export function isSafeHttpUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean) return true;
  if (clean.startsWith('/') && !clean.startsWith('//')) return true;
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeSlugId(input: string, fallbackPrefix = 'item'): string {
  const normalized = input
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);

  return normalized && VALID_ID_REGEX.test(normalized)
    ? normalized
    : `${fallbackPrefix}-${Date.now()}`;
}

export function sanitizeSku(input: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PRODUCT_LIMITS.skuMax);
  return cleaned.length >= 2 ? cleaned : `KCKR-${Math.floor(100 + Math.random() * 900)}`;
}

export function sanitizeCouponCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ş/g, 'S')
    .replace(/İ/g, 'I')
    .replace(/I/g, 'I')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, COUPON_LIMITS.codeMax);
}

export function validateCategoryForm(data: {
  name: string;
  subtitle: string;
  icon: string;
  sortOrder: number;
}): string | null {
  const cleanName = data.name.trim();
  if (cleanName.length < CATEGORY_LIMITS.nameMin || cleanName.length > CATEGORY_LIMITS.nameMax) {
    return 'Kategori adı 2 ile 60 karakter arasında olmalıdır.';
  }
  if (cleanName.toLocaleLowerCase('tr-TR') === 'tümü') {
    return '"Tümü" özel bir filtre adıdır, farklı bir kategori adı girin.';
  }
  if (data.subtitle.trim().length > CATEGORY_LIMITS.subtitleMax) {
    return 'Kategori alt açıklaması en fazla 140 karakter olmalıdır.';
  }
  if (!VALID_CATEGORY_ICONS.includes(data.icon as CategoryIconKey)) {
    return 'Geçerli bir kategori simgesi seçin.';
  }
  if (
    !Number.isInteger(data.sortOrder) ||
    data.sortOrder < CATEGORY_LIMITS.sortOrderMin ||
    data.sortOrder > CATEGORY_LIMITS.sortOrderMax
  ) {
    return 'Sıra numarası 0 ile 1000 arasında bir tam sayı olmalıdır.';
  }
  return null;
}

export function validateProductForm(data: {
  title: string;
  category: string;
  sku: string;
  price: number;
  compareAtPrice?: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
}): string | null {
  if (
    data.title.trim().length < PRODUCT_LIMITS.titleMin ||
    data.title.trim().length > PRODUCT_LIMITS.titleMax
  ) {
    return 'Ürün adı 2 ile 120 karakter arasında olmalıdır.';
  }
  const cleanCat = data.category.trim();
  if (cleanCat.length < CATEGORY_LIMITS.nameMin || cleanCat.length > CATEGORY_LIMITS.nameMax) {
    return 'Geçerli bir kategori seçin.';
  }
  if (data.sku.trim().length < PRODUCT_LIMITS.skuMin || !VALID_SKU_REGEX.test(data.sku.trim())) {
    return 'SKU yalnızca harf, rakam ve tire içermelidir.';
  }
  if (!Number.isFinite(data.price) || data.price <= 0 || data.price > PRODUCT_LIMITS.maxPrice) {
    return 'Fiyat 0 TL üzerinde geçerli bir sayı olmalıdır.';
  }
  if (
    data.compareAtPrice !== undefined &&
    data.compareAtPrice !== 0 &&
    (!Number.isFinite(data.compareAtPrice) ||
      data.compareAtPrice < data.price ||
      data.compareAtPrice > PRODUCT_LIMITS.maxPrice)
  ) {
    return 'Üstü çizili eski fiyat, satış fiyatına eşit veya büyük olmalıdır.';
  }
  if (!Number.isInteger(data.stock) || data.stock < 0 || data.stock > PRODUCT_LIMITS.maxStock) {
    return 'Stok adedi 0 veya üzeri bir tam sayı olmalıdır.';
  }
  if (
    data.description.trim().length < PRODUCT_LIMITS.descriptionMin ||
    data.description.trim().length > PRODUCT_LIMITS.descriptionMax
  ) {
    return 'Açıklama en az 10, en fazla 1500 karakter olmalıdır.';
  }
  if (data.material.trim().length < PRODUCT_LIMITS.materialMin) {
    return 'Malzeme bilgisi en az 2 karakter olmalıdır.';
  }
  if (data.dimensions.trim().length < PRODUCT_LIMITS.dimensionsMin) {
    return 'Boyut bilgisi en az 2 karakter olmalıdır.';
  }
  return null;
}

export function validateCouponForm(data: {
  code: string;
  title: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minCartAmount: number;
  usageLimit: number;
}): string | null {
  const code = data.code.trim().toUpperCase();
  if (
    code.length < COUPON_LIMITS.codeMin ||
    code.length > COUPON_LIMITS.codeMax ||
    !VALID_COUPON_CODE_REGEX.test(code)
  ) {
    return 'Kupon kodu 3-32 karakter arasında yalnızca büyük harf, rakam ve tire içermelidir.';
  }
  if (data.title.trim().length < COUPON_LIMITS.titleMin) {
    return 'Kupon başlığı en az 2 karakter olmalıdır.';
  }
  if (!Number.isFinite(data.discountValue) || data.discountValue <= 0) {
    return 'İndirim değeri 0’dan büyük olmalıdır.';
  }
  if (data.discountType === 'percent' && data.discountValue > 90) {
    return 'Yüzde indirim en fazla %90 olabilir.';
  }
  if (data.discountType === 'fixed' && data.discountValue > COUPON_LIMITS.maxFixedDiscount) {
    return 'Sabit indirim tutarı sınırı aşıyor.';
  }
  if (!Number.isFinite(data.minCartAmount) || data.minCartAmount < 0) {
    return 'Sepet alt limiti 0 veya üzeri olmalıdır.';
  }
  if (!Number.isInteger(data.usageLimit) || data.usageLimit < 0 || data.usageLimit > COUPON_LIMITS.maxUsageLimit) {
    return 'Kullanım limiti 0 (sınırsız) veya pozitif tam sayı olmalıdır.';
  }
  return null;
}

export function validateOrderForm(data: {
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  postalCode: string;
}): string | null {
  if (data.customerName.trim().length < ORDER_LIMITS.customerNameMin) {
    return 'Lütfen ad soyad bilgisini girin.';
  }
  if (data.customerPhone.trim().length < ORDER_LIMITS.customerPhoneMin) {
    return 'Lütfen geçerli bir telefon numarası girin.';
  }
  if (data.shippingAddress.trim().length < ORDER_LIMITS.shippingAddressMin) {
    return 'Lütfen açık teslimat adresini en az 10 karakter olarak girin.';
  }
  if (data.shippingCity.trim().length < ORDER_LIMITS.shippingCityMin) {
    return 'Lütfen şehir bilgisini girin.';
  }
  if (data.postalCode.trim().length < ORDER_LIMITS.postalCodeMin) {
    return 'Lütfen posta kodunu girin.';
  }
  return null;
}

export const WOMEN_PRODUCER_LIMITS = {
  applicantNameMin: 2,
  applicantNameMax: 120,
  workshopNameMax: 120,
  phoneMin: 7,
  phoneMax: 30,
  emailMax: 160,
  districtMin: 2,
  districtMax: 60,
  productSummaryMin: 15,
  productSummaryMax: 1200,
  adminNoteMax: 1000,
} as const;

export const WOMEN_PRODUCER_CATEGORIES: WomenProducerCategory[] = [
  'Reçel & Marmelat',
  'El Dokuma / Feretiko',
  'Yöresel Tatlı & Fırın',
  'Turşu & Kiler',
  'Çay & Yayla Bitkileri',
  'Süt Ürünleri & Bal',
  'El Sanatları & Hediyelik',
  'Diğer',
];

export const WOMEN_PRODUCER_SCALES: WomenProducerScale[] = [
  'Küçük Ölçekli Ev Üretimi',
  'Düzenli Atölye Üretimi',
  'Kooperatif / Toplu Üretim',
];

export const WOMEN_PRODUCER_STATUSES: WomenProducerApplicationStatus[] = [
  'Yeni Başvuru',
  'İnceleniyor',
  'Onaylandı',
  'Arşivlendi',
];

export function validateWomenProducerApplicationForm(data: {
  applicantName: string;
  workshopName: string;
  phone: string;
  email: string;
  district: string;
  productCategory: string;
  productionScale: string;
  productSummary: string;
}): string | null {
  const applicantName = data.applicantName.trim();
  const workshopName = data.workshopName.trim();
  const phone = data.phone.trim();
  const email = data.email.trim();
  const district = data.district.trim();
  const productSummary = data.productSummary.trim();

  if (
    applicantName.length < WOMEN_PRODUCER_LIMITS.applicantNameMin ||
    applicantName.length > WOMEN_PRODUCER_LIMITS.applicantNameMax
  ) {
    return 'Ad soyad bilgisi 2 ile 120 karakter arasında olmalıdır.';
  }
  if (workshopName.length > WOMEN_PRODUCER_LIMITS.workshopNameMax) {
    return 'Atölye veya kooperatif adı en fazla 120 karakter olmalıdır.';
  }
  if (
    phone.length < WOMEN_PRODUCER_LIMITS.phoneMin ||
    phone.length > WOMEN_PRODUCER_LIMITS.phoneMax
  ) {
    return 'Lütfen geçerli bir telefon numarası girin (7-30 karakter).';
  }
  if (email.length > WOMEN_PRODUCER_LIMITS.emailMax) {
    return 'E-posta adresi en fazla 160 karakter olmalıdır.';
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Lütfen geçerli bir e-posta adresi girin veya bu alanı boş bırakın.';
  }
  if (
    district.length < WOMEN_PRODUCER_LIMITS.districtMin ||
    district.length > WOMEN_PRODUCER_LIMITS.districtMax
  ) {
    return 'Lütfen ilçe veya şehir bilgisini girin.';
  }
  if (!WOMEN_PRODUCER_CATEGORIES.includes(data.productCategory as WomenProducerCategory)) {
    return 'Lütfen geçerli bir ürün kategorisi seçin.';
  }
  if (!WOMEN_PRODUCER_SCALES.includes(data.productionScale as WomenProducerScale)) {
    return 'Lütfen üretim ölçeğini seçin.';
  }
  if (
    productSummary.length < WOMEN_PRODUCER_LIMITS.productSummaryMin ||
    productSummary.length > WOMEN_PRODUCER_LIMITS.productSummaryMax
  ) {
    return 'Ürün ve üretim açıklaması en az 15, en fazla 1200 karakter olmalıdır.';
  }
  return null;
}
