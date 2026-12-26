import type { CartItem, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD } from '../data/seedCatalog';
import { getDemoReviewsForProduct, loadUserReviews } from './accountData';

export type SmartSortMode =
  | 'smart'
  | 'bestsellers'
  | 'top-rated'
  | 'price-asc'
  | 'price-desc'
  | 'newest-harvest';

export interface SmartSortOption {
  id: SmartSortMode;
  label: string;
  shortLabel: string;
}

export const SMART_SORT_OPTIONS: SmartSortOption[] = [
  { id: 'smart', label: 'Akıllı Sıralama', shortLabel: 'Akıllı Sıralama' },
  { id: 'bestsellers', label: 'Çok Satanlar', shortLabel: 'Çok Satanlar' },
  { id: 'top-rated', label: 'Yüksek Puanlılar', shortLabel: 'Yüksek Puan' },
  { id: 'newest-harvest', label: 'Yeni Hasat & Taze', shortLabel: 'Yeni Hasat' },
  { id: 'price-asc', label: 'En Düşük Fiyat', shortLabel: 'En Düşük Fiyat' },
  { id: 'price-desc', label: 'En Yüksek Fiyat', shortLabel: 'En Yüksek Fiyat' },
];

export interface ProductMetrics {
  avgRating: number;
  reviewCount: number;
  popularityScore: number;
  freshnessScore: number;
  smartScore: number;
  isGeoIndicated: boolean;
  isFreshOrColdChain: boolean;
  isFreeShipping: boolean;
  isRecommendedPairing: boolean;
}

const COMPLEMENTARY_CATEGORIES: Record<ProductCategory, ProductCategory[]> = {
  'Bal & Kahvaltılık': ['Peynir & Tereyağı', 'Rize Çayı', 'Yöresel Tatlı & Fırın'],
  'Peynir & Tereyağı': ['Yöresel Kiler & Turşu', 'Bal & Kahvaltılık', 'Hediyelik Eşya'],
  'Rize Çayı': ['Yöresel Tatlı & Fırın', 'Hediyelik Eşya', 'Bal & Kahvaltılık'],
  'Taze Meyve': ['Bal & Kahvaltılık', 'Rize Çayı', 'Yöresel Tatlı & Fırın'],
  Rizespor: ['Rizespor', 'Hediyelik Eşya', 'Rize Çayı'],
  'Yöresel Tatlı & Fırın': ['Rize Çayı', 'Peynir & Tereyağı', 'Bal & Kahvaltılık'],
  'Yöresel Kiler & Turşu': ['Peynir & Tereyağı', 'Bal & Kahvaltılık', 'Hediyelik Eşya'],
  'Hediyelik Eşya': ['Rize Çayı', 'Bal & Kahvaltılık', 'Yöresel Tatlı & Fırın'],
};

const FLAGSHIP_IDS = new Set([
  'kackar-anzer-bali',
  'kackar-koy-tereyagi',
  'kackar-kolot-peyniri',
  'kackar-mayis-cayi',
  'rize-mandalinasi',
  'rize-laz-boregi',
  'cayeli-kuru-fasulye',
  'rize-kavurmasi',
  'kackar-feretiko-ortu',
  'rizespor-taraftar-atkisi',
  'rize-kestane-bali',
  'rize-kel-simit',
  'rize-hediye-sepeti',
  'rize-kivisi',
  'rize-filiz-cay',
]);

const FRESH_BADGE_KEYWORDS = [
  'yeni hasat',
  'dalından taze',
  'günlük pişirim',
  'haftalık taze',
  'ilk sürgün',
  'taze üretim',
  'soğuk zincir',
  'yeni mahsul',
  'bahçe hasadı',
];

const GEO_BADGE_KEYWORDS = ['coğrafi işaret', 'çayeli usulü', 'el dokuma', 'el dövmesi'];

function normalizeTr(value: string): string {
  return value.toLocaleLowerCase('tr-TR').trim();
}

export function buildProductMetricsMap(
  products: Product[],
  _cart: CartItem[] = [],
  wishlistIds: Set<string> = new Set(),
): Map<string, ProductMetrics> {
  const userReviews = loadUserReviews();
  const userReviewsByProduct = new Map<string, number[]>();
  for (const rev of userReviews) {
    const arr = userReviewsByProduct.get(rev.productId) ?? [];
    arr.push(Math.min(5, Math.max(1, Math.round(rev.rating))));
    userReviewsByProduct.set(rev.productId, arr);
  }

  // Determine complementary categories from wishlist items (cart changes never reorder products)
  const affinityCategories = new Set<ProductCategory>();
  for (const p of products) {
    if (wishlistIds.has(p.id)) {
      const complements = COMPLEMENTARY_CATEGORIES[p.category] ?? [];
      for (const c of complements) affinityCategories.add(c);
    }
  }

  const map = new Map<string, ProductMetrics>();

  for (const product of products) {
    const demoReviews = getDemoReviewsForProduct(product);
    const userRatings = userReviewsByProduct.get(product.id) ?? [];
    const totalCount = demoReviews.length + userRatings.length;

    let ratingSum = 0;
    let totalHelpful = 0;
    for (const r of demoReviews) {
      ratingSum += r.rating;
      totalHelpful += r.helpfulCount;
    }
    for (const r of userRatings) {
      ratingSum += r;
    }
    const avgRating = totalCount > 0 ? ratingSum / totalCount : 4.7;

    const badgeNorm = normalizeTr(product.badge || '');
    const titleNorm = normalizeTr(product.title);

    const isGeoIndicated =
      GEO_BADGE_KEYWORDS.some((kw) => badgeNorm.includes(kw)) ||
      titleNorm.includes('coğrafi işaret');

    const isFreshOrColdChain =
      product.category === 'Taze Meyve' ||
      product.category === 'Peynir & Tereyağı' ||
      FRESH_BADGE_KEYWORDS.some((kw) => badgeNorm.includes(kw));

    const isFreeShipping = product.price >= FREE_SHIPPING_THRESHOLD;

    // Freshness score (0–100)
    let freshnessScore = 20;
    if (FRESH_BADGE_KEYWORDS.some((kw) => badgeNorm.includes(kw))) freshnessScore += 42;
    if (product.category === 'Taze Meyve') freshnessScore += 28;
    else if (product.category === 'Peynir & Tereyağı') freshnessScore += 22;
    else if (product.category === 'Yöresel Tatlı & Fırın') freshnessScore += 18;
    else if (product.category === 'Rize Çayı') freshnessScore += 14;
    if (product.featured) freshnessScore += 8;
    if (product.stock <= 0) freshnessScore -= 80;

    // Popularity score (0–100)
    let popularityScore = avgRating * 10 + Math.min(20, totalHelpful * 0.4) + totalCount * 1.8;
    if (FLAGSHIP_IDS.has(product.id)) popularityScore += 24;
    if (product.featured) popularityScore += 14;
    if (badgeNorm.includes('çok satan')) popularityScore += 20;
    if (isGeoIndicated) popularityScore += 10;
    if (product.stock <= 0) popularityScore -= 90;

    // Multi-signal Hepsiburada-style Smart Score (stable across cart add/remove actions)
    let smartScore = 0;
    // 1. Stock & availability foundation
    smartScore += product.stock > 0 ? 40 : -120;
    if (product.stock > 0 && product.stock <= 10) {
      // Scarcity / artisanal limited batch slight nudge
      smartScore += 4;
    }

    // 2. Editorial & regional authority
    if (product.featured) smartScore += 26;
    if (FLAGSHIP_IDS.has(product.id)) smartScore += 16;
    if (isGeoIndicated) smartScore += 12;
    if (badgeNorm.includes('çok satan')) smartScore += 12;
    if (FRESH_BADGE_KEYWORDS.some((kw) => badgeNorm.includes(kw))) smartScore += 10;

    // 3. Bayesian-smoothed customer rating quality
    const bayesianRating = (avgRating * totalCount + 4.7 * 4) / (totalCount + 4);
    smartScore += (bayesianRating - 4.0) * 28;

    // 4. Visual richness & price-tier balance (sweet spot ₺220–₺1.900 converts best)
    if (product.imageUrl) smartScore += 6;
    if (product.price >= 220 && product.price <= 1900) smartScore += 6;
    if (isFreeShipping) smartScore += 5;

    // 5. Personalization: wishlist complementary affinity
    const isRecommendedPairing = affinityCategories.has(product.category);
    if (isRecommendedPairing) {
      smartScore += 14;
    }
    if (wishlistIds.has(product.id)) {
      smartScore += 9;
    }

    map.set(product.id, {
      avgRating,
      reviewCount: totalCount,
      popularityScore,
      freshnessScore,
      smartScore,
      isGeoIndicated,
      isFreshOrColdChain,
      isFreeShipping,
      isRecommendedPairing,
    });
  }

  return map;
}

/**
 * Round-robin category diversification so "Akıllı Sıralama" never dumps 7 identical-category
 * products in a row on the homepage; every row presents rich Rize variety while preserving
 * each product's relative smart rank.
 */
export function interleaveByCategory(
  sortedProducts: Product[],
  metricsMap: Map<string, ProductMetrics>,
): Product[] {
  const inStock = sortedProducts.filter((p) => p.stock > 0);
  const outOfStock = sortedProducts.filter((p) => p.stock <= 0);

  const buckets = new Map<ProductCategory, Product[]>();
  for (const product of inStock) {
    const bucket = buckets.get(product.category) ?? [];
    bucket.push(product);
    buckets.set(product.category, bucket);
  }

  // Order category buckets by their highest-ranked item's smart score
  const orderedCategories = Array.from(buckets.keys()).sort((catA, catB) => {
    const topA = buckets.get(catA)?.[0];
    const topB = buckets.get(catB)?.[0];
    const scoreA = topA ? (metricsMap.get(topA.id)?.smartScore ?? 0) : 0;
    const scoreB = topB ? (metricsMap.get(topB.id)?.smartScore ?? 0) : 0;
    return scoreB - scoreA;
  });

  const interleaved: Product[] = [];
  let round = 0;
  let remaining = inStock.length;

  while (remaining > 0) {
    for (const cat of orderedCategories) {
      const bucket = buckets.get(cat);
      if (bucket && round < bucket.length) {
        interleaved.push(bucket[round]);
        remaining -= 1;
      }
    }
    round += 1;
  }

  return [...interleaved, ...outOfStock];
}

export function sortProductsSmartly(
  products: Product[],
  mode: SmartSortMode,
  metricsMap: Map<string, ProductMetrics>,
  diversifyCategories: boolean,
): Product[] {
  const list = [...products];

  const stockCompare = (a: Product, b: Product) => {
    const aIn = a.stock > 0 ? 1 : 0;
    const bIn = b.stock > 0 ? 1 : 0;
    return bIn - aIn;
  };

  switch (mode) {
    case 'price-asc':
      return list.sort((a, b) => stockCompare(a, b) || a.price - b.price);

    case 'price-desc':
      return list.sort((a, b) => stockCompare(a, b) || b.price - a.price);

    case 'top-rated':
      return list.sort((a, b) => {
        const sc = stockCompare(a, b);
        if (sc !== 0) return sc;
        const mA = metricsMap.get(a.id);
        const mB = metricsMap.get(b.id);
        const ratingDiff = (mB?.avgRating ?? 0) - (mA?.avgRating ?? 0);
        if (Math.abs(ratingDiff) > 0.01) return ratingDiff;
        const countDiff = (mB?.reviewCount ?? 0) - (mA?.reviewCount ?? 0);
        if (countDiff !== 0) return countDiff;
        return (mB?.smartScore ?? 0) - (mA?.smartScore ?? 0);
      });

    case 'bestsellers':
      return list.sort((a, b) => {
        const sc = stockCompare(a, b);
        if (sc !== 0) return sc;
        return (
          (metricsMap.get(b.id)?.popularityScore ?? 0) -
          (metricsMap.get(a.id)?.popularityScore ?? 0)
        );
      });

    case 'newest-harvest':
      return list.sort((a, b) => {
        const sc = stockCompare(a, b);
        if (sc !== 0) return sc;
        const freshDiff =
          (metricsMap.get(b.id)?.freshnessScore ?? 0) -
          (metricsMap.get(a.id)?.freshnessScore ?? 0);
        if (freshDiff !== 0) return freshDiff;
        return (
          (metricsMap.get(b.id)?.smartScore ?? 0) - (metricsMap.get(a.id)?.smartScore ?? 0)
        );
      });

    case 'smart':
    default: {
      list.sort(
        (a, b) =>
          (metricsMap.get(b.id)?.smartScore ?? 0) - (metricsMap.get(a.id)?.smartScore ?? 0),
      );
      return diversifyCategories ? interleaveByCategory(list, metricsMap) : list;
    }
  }
}

export function getShowcasePicks(
  products: Product[],
  metricsMap: Map<string, ProductMetrics>,
  count = 10,
): Product[] {
  const smartSorted = sortProductsSmartly(products, 'smart', metricsMap, true);
  return smartSorted.filter((p) => p.stock > 0).slice(0, count);
}
