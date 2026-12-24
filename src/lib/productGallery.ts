import type { Product, ProductCategory } from '../types';

export const CATEGORY_GALLERY_DEFAULTS: Record<ProductCategory, string[]> = {
  'Bal & Kahvaltılık': [
    '/src/assets/images/gallery_honey_serving_1798116612082.jpg',
    '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    '/src/assets/images/banner_fresh_packing_clean_1798115942466.jpg',
    '/src/assets/images/banner_free_shipping_1798115927099.jpg',
  ],
  'Peynir & Tereyağı': [
    '/src/assets/images/gallery_dairy_breakfast_1798116611141.jpg',
    '/src/assets/images/banner_cold_chain_1798115928316.jpg',
    '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    '/src/assets/images/banner_free_shipping_1798115927099.jpg',
  ],
  'Rize Çayı': [
    '/src/assets/images/gallery_tea_brewing_1798116611499.jpg',
    '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    '/src/assets/images/banner_fresh_packing_clean_1798115942466.jpg',
    '/src/assets/images/banner_free_shipping_1798115927099.jpg',
  ],
  'Hediyelik Eşya': [
    '/src/assets/images/gallery_gift_artisan_1798116610606.jpg',
    '/src/assets/images/banner_fresh_packing_clean_1798115942466.jpg',
    '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    '/src/assets/images/banner_free_shipping_1798115927099.jpg',
  ],
};

export interface GallerySlide {
  url: string;
  label: string;
}

const DEFAULT_LABELS = [
  'Ürün Görseli',
  'Sunum & Detay',
  'Rize Kaynağı',
  'Özenli Paketleme',
  'Güvenli Kargo',
];

/**
 * Builds the ordered product gallery array (at least 5 distinct visuals when possible,
 * up to 8 custom images saved by the admin).
 */
export function getProductGallery(product: Product): GallerySlide[] {
  const custom = Array.isArray(product.imageUrls)
    ? product.imageUrls.map((u) => u.trim()).filter(Boolean)
    : [];

  const unique: string[] = [];
  const pushUnique = (url: string) => {
    const clean = url.trim();
    if (clean && !unique.includes(clean)) {
      unique.push(clean);
    }
  };

  if (product.imageUrl) {
    pushUnique(product.imageUrl);
  }
  for (const url of custom) {
    pushUnique(url);
  }

  // If the admin has not yet configured 5 distinct images, fill with category-relevant context photos
  if (unique.length < 5) {
    const defaults = CATEGORY_GALLERY_DEFAULTS[product.category] || [];
    for (const fallback of defaults) {
      if (unique.length >= 5) break;
      pushUnique(fallback);
    }
  }

  return unique.slice(0, 8).map((url, idx) => ({
    url,
    label:
      idx === 0
        ? product.title
        : custom.length >= 5
          ? `${product.title} — Görsel ${idx + 1}`
          : `${product.title} — ${DEFAULT_LABELS[idx] || `Görsel ${idx + 1}`}`,
  }));
}
