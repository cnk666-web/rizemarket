import type { PaymentMethod, ProductCategory } from '../types';

// Exact limits synchronized with firebase-blueprint.json & firestore.rules
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_SKU_REGEX = /^[a-zA-Z0-9_-]+$/;

export const PRODUCT_LIMITS = {
  titleMin: 2,
  titleMax: 120,
  skuMin: 2,
  skuMax: 40,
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
} as const;

export const VALID_CATEGORIES: ProductCategory[] = [
  'Bal & Kahvaltılık',
  'Peynir & Tereyağı',
  'Rize Çayı',
  'Hediyelik Eşya',
];
export const VALID_PAYMENT_METHODS: PaymentMethod[] = ['Kapıda Ödeme', 'Kredi Kartı'];

export function sanitizeSlugId(input: string, fallbackPrefix = 'item'): string {
  const normalized = input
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

export function validateProductForm(data: {
  title: string;
  category: string;
  sku: string;
  price: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
}): string | null {
  if (data.title.trim().length < PRODUCT_LIMITS.titleMin || data.title.trim().length > PRODUCT_LIMITS.titleMax) {
    return 'Ürün adı 2 ile 120 karakter arasında olmalıdır.';
  }
  if (!VALID_CATEGORIES.includes(data.category as ProductCategory)) {
    return 'Geçerli bir kategori seçin.';
  }
  if (data.sku.trim().length < PRODUCT_LIMITS.skuMin || !VALID_SKU_REGEX.test(data.sku.trim())) {
    return 'SKU yalnızca harf, rakam ve tire içermelidir.';
  }
  if (!Number.isFinite(data.price) || data.price <= 0 || data.price > PRODUCT_LIMITS.maxPrice) {
    return 'Fiyat 0 TL üzerinde geçerli bir sayı olmalıdır.';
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
