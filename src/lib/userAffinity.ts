import type { CartItem, Product, ProductCategory } from '../types';
import type { ProductMetrics } from './smartSort';
import { interleaveByCategory } from './smartSort';

const STORAGE_KEY = 'kackar_sepeti_user_affinity_v1';
const MAX_TRACKED_PRODUCTS = 60;
const MAX_TRACKED_CATEGORIES = 20;

export interface ProductVisitEntry {
  productId: string;
  visitCount: number;
  lastVisitedAt: number;
  category: ProductCategory;
  title: string;
  sku: string;
  badge: string;
  material: string;
  price: number;
  isWomenCraft?: boolean;
}

export interface CategoryVisitEntry {
  category: ProductCategory;
  visitCount: number;
  lastVisitedAt: number;
}

export interface UserAffinityProfile {
  visits: Record<string, ProductVisitEntry>;
  categoryVisits: Record<string, CategoryVisitEntry>;
  cartSignals: Record<string, { count: number; lastAt: number }>;
}

const EMPTY_PROFILE: UserAffinityProfile = {
  visits: {},
  categoryVisits: {},
  cartSignals: {},
};

const COMPLEMENTARY_CATEGORIES: Record<string, string[]> = {
  'Bal & Kahvaltılık': ['Peynir & Tereyağı', 'Rize Çayı', 'Yöresel Tatlı & Fırın'],
  'Peynir & Tereyağı': ['Yöresel Kiler & Turşu', 'Bal & Kahvaltılık', 'Hediyelik Eşya'],
  'Rize Çayı': ['Yöresel Tatlı & Fırın', 'Hediyelik Eşya', 'Bal & Kahvaltılık'],
  'Taze Meyve': ['Bal & Kahvaltılık', 'Rize Çayı', 'Yöresel Tatlı & Fırın'],
  Rizespor: ['Rizespor', 'Hediyelik Eşya', 'Rize Çayı'],
  'Yöresel Tatlı & Fırın': ['Rize Çayı', 'Peynir & Tereyağı', 'Bal & Kahvaltılık'],
  'Yöresel Kiler & Turşu': ['Peynir & Tereyağı', 'Bal & Kahvaltılık', 'Hediyelik Eşya'],
  'Hediyelik Eşya': ['Rize Çayı', 'Bal & Kahvaltılık', 'Yöresel Tatlı & Fırın'],
};

// Generic filler words excluded from brand/model similarity matching
const STOPWORDS = new Set([
  've',
  'ile',
  'icin',
  'için',
  'ozel',
  'özel',
  'dogal',
  'doğal',
  'yoresel',
  'yöresel',
  'taze',
  'hakiki',
  'organik',
  'el',
  'yapimi',
  'yapımı',
  'katkisiz',
  'katkısız',
  'net',
  'cam',
  'kavanoz',
  'paket',
  'kutu',
  'gram',
  'adet',
  'seti',
  'set',
  'urun',
  'ürün',
  'yeni',
  'hasat',
  'rize',
  'karadeniz',
  'koy',
  'köy',
  'yayla',
  'yaylası',
  'yaylasi',
  '100',
  '500',
  '250',
  '450',
  '850',
  '900',
  '1000',
]);

// Light Turkish inflection normalization so "balı" == "bal", "çayı" == "çay", "atkısı" == "atkı", etc.
const STEM_ALIASES: Array<[RegExp, string]> = [
  [/^(bal)[ıiuü]?n?$/, 'bal'],
  [/^(çay|cay)[ıiuü]?n?$/, 'cay'],
  [/^(peynir)[iı]?$/, 'peynir'],
  [/^(tereyağ|tereyag)[ıi]?$/, 'tereyag'],
  [/^(atkı|atki)(s[ıi])?$/, 'atki'],
  [/^(bere)(si)?$/, 'bere'],
  [/^(kupa)(s[ıi])?$/, 'kupa'],
  [/^(forma)(s[ıi])?$/, 'forma'],
  [/^(reçel|recel)[iı]?$/, 'recel'],
  [/^(pekmez)[iı]?$/, 'pekmez'],
  [/^(börek|borek|böreğ|boreg)[iı]?$/, 'borek'],
  [/^(simit|simid)[iı]?$/, 'simit'],
  [/^(lokum)[uü]?$/, 'lokum'],
  [/^(fasulye)(si)?$/, 'fasulye'],
  [/^(kavurma)(s[ıi])?$/, 'kavurma'],
  [/^(turşu|tursu)(su)?$/, 'tursu'],
  [/^(mandalina)(s[ıi])?$/, 'mandalina'],
  [/^(kivi)(si)?$/, 'kivi'],
  [/^(fındık|findik|fındığ|findig)[ıi]?$/, 'findik'],
  [/^(mısır|misir)[ıi]?$/, 'misir'],
  [/^(bakır|bakir)[ıi]?$/, 'bakir'],
  [/^(bez)[iı]?$/, 'bez'],
  [/^(örtü|ortu)(s[uü])?$/, 'ortu'],
  [/^(şal|sal)[ıi]?$/, 'sal'],
  [/^(sepet)[iı]?$/, 'sepet'],
  [/^(sahan)[ıi]?$/, 'sahan'],
  [/^(taraftar)[ıi]?$/, 'taraftar'],
  [/^(rizespor)(lu|un)?$/, 'rizespor'],
  [/^(çaykur|caykur)(un)?$/, 'caykur'],
  [/^(anzer)(in)?$/, 'anzer'],
  [/^(hemşin|hemsin)(in)?$/, 'hemsin'],
  [/^(çayeli|cayeli)(nin)?$/, 'cayeli'],
  [/^(ayder)(in)?$/, 'ayder'],
  [/^(ikizdere)(nin)?$/, 'ikizdere'],
  [/^(kaçkar|kackar)(ın|in)?$/, 'kackar'],
  [/^(feretiko)(su)?$/, 'feretiko'],
  [/^(kestane)(li|si)?$/, 'kestane'],
  [/^(çiçek|cicek)(li|si)?$/, 'cicek'],
  [/^(kolot)(u)?$/, 'kolot'],
  [/^(minci)(si)?$/, 'minci'],
  [/^(tulum)(u)?$/, 'tulum'],
  [/^(muhlama)(lık|lik)?$/, 'muhlama'],
  [/^(filiz)(i)?$/, 'filiz'],
  [/^(mayıs|mayis)(ı|i)?$/, 'mayis'],
  [/^(yeşil|yesil)$/, 'yesil'],
  [/^(beyaz)$/, 'beyaz'],
  [/^(siyah)$/, 'siyah'],
];

function foldTurkish(raw: string): string {
  return raw
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function canonicalizeToken(rawToken: string): string | null {
  const clean = rawToken.trim().toLocaleLowerCase('tr-TR');
  if (clean.length < 2) return null;
  if (/^\d+$/.test(clean)) return null;

  const folded = foldTurkish(clean);
  if (STOPWORDS.has(clean) || STOPWORDS.has(folded)) return null;

  for (const [pattern, stem] of STEM_ALIASES) {
    if (pattern.test(clean) || pattern.test(folded)) {
      return stem;
    }
  }

  // Light generic suffix strip for 5+ char Turkish words (keeps brand/model roots intact)
  if (folded.length >= 6) {
    const stripped = folded.replace(/(lari|leri|lik|luk|siz|suz|si|su)$/, '');
    if (stripped.length >= 4 && !STOPWORDS.has(stripped)) {
      return stripped;
    }
  }

  return folded;
}

/**
 * Extracts brand, origin, series, and model keywords from a product's title, material, badge, and SKU.
 */
export function extractProductTokens(source: {
  title: string;
  material?: string;
  badge?: string;
  sku?: string;
}): Set<string> {
  const tokens = new Set<string>();
  const combined = `${source.title} ${source.badge ?? ''} ${source.material ?? ''}`;
  const rawParts = combined.split(/[^a-zA-Z0-9çğıöşüÇĞİÖŞÜ]+/);

  for (const part of rawParts) {
    const token = canonicalizeToken(part);
    if (token) tokens.add(token);
  }

  // Also capture alphanumeric SKU brand/model prefix (e.g. "RIZE-BAL" or "RZSP")
  const skuPrefix = extractSkuFamily(source.sku ?? '');
  if (skuPrefix) {
    tokens.add(`sku:${skuPrefix}`);
  }

  return tokens;
}

function extractSkuFamily(sku: string): string {
  const parts = sku
    .trim()
    .toUpperCase()
    .split(/[-_\s]+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}-${parts[1]}`;
  }
  return parts[0] ?? '';
}

function trimVisits(
  visits: Record<string, ProductVisitEntry>,
): Record<string, ProductVisitEntry> {
  const entries = Object.values(visits);
  if (entries.length <= MAX_TRACKED_PRODUCTS) return visits;

  entries.sort(
    (a, b) =>
      b.visitCount * 1000 + b.lastVisitedAt / 1_000_000 -
      (a.visitCount * 1000 + a.lastVisitedAt / 1_000_000),
  );
  const next: Record<string, ProductVisitEntry> = {};
  for (const entry of entries.slice(0, MAX_TRACKED_PRODUCTS)) {
    next[entry.productId] = entry;
  }
  return next;
}

function trimCategoryVisits(
  categoryVisits: Record<string, CategoryVisitEntry>,
): Record<string, CategoryVisitEntry> {
  const entries = Object.values(categoryVisits);
  if (entries.length <= MAX_TRACKED_CATEGORIES) return categoryVisits;

  entries.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
  const next: Record<string, CategoryVisitEntry> = {};
  for (const entry of entries.slice(0, MAX_TRACKED_CATEGORIES)) {
    next[entry.category] = entry;
  }
  return next;
}

export function loadUserAffinity(): UserAffinityProfile {
  if (typeof window === 'undefined') return EMPTY_PROFILE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROFILE;
    const parsed = JSON.parse(raw) as Partial<UserAffinityProfile>;
    return {
      visits: parsed.visits && typeof parsed.visits === 'object' ? parsed.visits : {},
      categoryVisits:
        parsed.categoryVisits && typeof parsed.categoryVisits === 'object'
          ? parsed.categoryVisits
          : {},
      cartSignals:
        parsed.cartSignals && typeof parsed.cartSignals === 'object' ? parsed.cartSignals : {},
    };
  } catch {
    return EMPTY_PROFILE;
  }
}

function saveUserAffinity(profile: UserAffinityProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore private-mode / quota storage failures
  }
}

export function recordUserProductVisit(product: Product): UserAffinityProfile {
  const current = loadUserAffinity();
  const now = Date.now();
  const existing = current.visits[product.id];

  const nextVisits = trimVisits({
    ...current.visits,
    [product.id]: {
      productId: product.id,
      visitCount: (existing?.visitCount ?? 0) + 1,
      lastVisitedAt: now,
      category: product.category,
      title: product.title,
      sku: product.sku,
      badge: product.badge ?? '',
      material: product.material ?? '',
      price: product.price,
      isWomenCraft: product.isWomenCraft,
    },
  });

  const existingCat = current.categoryVisits[product.category];
  const nextCategoryVisits = trimCategoryVisits({
    ...current.categoryVisits,
    [product.category]: {
      category: product.category,
      visitCount: (existingCat?.visitCount ?? 0) + 1,
      lastVisitedAt: now,
    },
  });

  const next: UserAffinityProfile = {
    ...current,
    visits: nextVisits,
    categoryVisits: nextCategoryVisits,
  };
  saveUserAffinity(next);
  return next;
}

export function recordUserCategoryVisit(category: ProductCategory): UserAffinityProfile {
  if (!category || category === 'Tümü') return loadUserAffinity();
  const current = loadUserAffinity();
  const now = Date.now();
  const existing = current.categoryVisits[category];

  const next: UserAffinityProfile = {
    ...current,
    categoryVisits: trimCategoryVisits({
      ...current.categoryVisits,
      [category]: {
        category,
        visitCount: (existing?.visitCount ?? 0) + 1,
        lastVisitedAt: now,
      },
    }),
  };
  saveUserAffinity(next);
  return next;
}

export function recordUserCartAffinity(product: Product): UserAffinityProfile {
  const current = loadUserAffinity();
  const now = Date.now();
  const existing = current.cartSignals[product.id];

  const next: UserAffinityProfile = {
    ...current,
    cartSignals: {
      ...current.cartSignals,
      [product.id]: {
        count: (existing?.count ?? 0) + 1,
        lastAt: now,
      },
    },
  };
  saveUserAffinity(next);
  return next;
}

function recencyDecay(timestampMs: number, nowMs: number): number {
  const ageHours = Math.max(0, (nowMs - timestampMs) / (1000 * 60 * 60));
  // Smooth half-life of ~7 days so recent browsing feels immediate while frequent favorites endure
  return Math.exp(-ageHours / (24 * 7));
}

export interface PersonalizedRecommendationResult {
  products: Product[];
  hasPersonalSignals: boolean;
  visitedCount: number;
}

/**
 * Ranks storefront products for "Sana Özel Önerilenler" using:
 * 1. The visitor's most frequently & recently opened products (direct revisit affinity)
 * 2. Brand, series, SKU family, model/type tokens, category, material, and price-tier similarity
 * 3. Wishlist, cart, and category browsing signals
 * 4. Seamless smart-score fallback when personal signals are absent or sparse
 */
export function rankPersonalizedProducts(
  products: Product[],
  metricsMap: Map<string, ProductMetrics>,
  affinity: UserAffinityProfile | undefined,
  wishlistIds: Set<string>,
  cart: CartItem[],
): PersonalizedRecommendationResult {
  const activeProducts = products.filter((p) => p.active);
  if (activeProducts.length === 0) {
    return { products: [], hasPersonalSignals: false, visitedCount: 0 };
  }

  const now = Date.now();
  const visitsList = Object.values(affinity?.visits ?? {});
  const catVisitsList = Object.values(affinity?.categoryVisits ?? {});
  const cartIds = new Set(cart.map((c) => c.productId));
  const cartSignalIds = Object.keys(affinity?.cartSignals ?? {});

  const hasPersonalSignals =
    visitsList.length > 0 ||
    catVisitsList.length > 0 ||
    wishlistIds.size > 0 ||
    cartIds.size > 0 ||
    cartSignalIds.length > 0;

  // First-time visitor with zero history: return smart category-diversified showcase
  if (!hasPersonalSignals) {
    const sorted = [...activeProducts].sort(
      (a, b) =>
        (metricsMap.get(b.id)?.smartScore ?? 0) - (metricsMap.get(a.id)?.smartScore ?? 0),
    );
    return {
      products: interleaveByCategory(sorted, metricsMap),
      hasPersonalSignals: false,
      visitedCount: 0,
    };
  }

  const productById = new Map(activeProducts.map((p) => [p.id, p]));

  // Precompute tokens + catalog IDF weights so specific brand/model words outweigh generic words
  const tokensByProductId = new Map<string, Set<string>>();
  const docFreq = new Map<string, number>();

  for (const product of activeProducts) {
    const tokens = extractProductTokens(product);
    tokensByProductId.set(product.id, tokens);
    for (const token of tokens) {
      docFreq.set(token, (docFreq.get(token) ?? 0) + 1);
    }
  }

  const totalDocs = Math.max(1, activeProducts.length);
  const tokenIdf = (token: string): number => {
    const df = docFreq.get(token) ?? 1;
    // Specific brand/model/SKU tokens appearing in 2–6 products get highest discriminative weight
    const idf = Math.log((totalDocs + 1) / (df + 0.5)) + 0.6;
    return token.startsWith('sku:') ? idf * 1.35 : idf;
  };

  // Build weighted interest anchors from: visited products + wishlisted products + carted products
  interface InterestAnchor {
    productId: string;
    weight: number;
    category: ProductCategory;
    price: number;
    isWomenCraft: boolean;
    tokens: Set<string>;
    isDirectVisit: boolean;
  }

  const anchorMap = new Map<string, InterestAnchor>();

  const upsertAnchor = (
    productId: string,
    addedWeight: number,
    fallbackMeta?: {
      category: ProductCategory;
      price: number;
      isWomenCraft?: boolean;
      tokens: Set<string>;
    },
    isDirectVisit = false,
  ) => {
    const liveProduct = productById.get(productId);
    const existing = anchorMap.get(productId);
    if (existing) {
      existing.weight += addedWeight;
      if (isDirectVisit) existing.isDirectVisit = true;
      return;
    }
    if (liveProduct) {
      anchorMap.set(productId, {
        productId,
        weight: addedWeight,
        category: liveProduct.category,
        price: liveProduct.price,
        isWomenCraft: Boolean(liveProduct.isWomenCraft),
        tokens: tokensByProductId.get(liveProduct.id) ?? extractProductTokens(liveProduct),
        isDirectVisit,
      });
    } else if (fallbackMeta) {
      anchorMap.set(productId, {
        productId,
        weight: addedWeight,
        category: fallbackMeta.category,
        price: fallbackMeta.price,
        isWomenCraft: Boolean(fallbackMeta.isWomenCraft),
        tokens: fallbackMeta.tokens,
        isDirectVisit,
      });
    }
  };

  // 1. Direct product visits (primary signal: visit frequency + recency)
  for (const v of visitsList) {
    const decay = recencyDecay(v.lastVisitedAt, now);
    const freqWeight = (1.15 + Math.log2(v.visitCount + 1) * 1.1) * (0.4 + 0.6 * decay);
    upsertAnchor(
      v.productId,
      freqWeight,
      {
        category: v.category,
        price: v.price,
        isWomenCraft: v.isWomenCraft,
        tokens: extractProductTokens(v),
      },
      true,
    );
  }

  // 2. Wishlist items (strong preference signal)
  for (const pid of wishlistIds) {
    upsertAnchor(pid, 1.45, undefined, false);
  }

  // 3. Cart items & recent cart adds
  for (const pid of cartIds) {
    upsertAnchor(pid, 1.25, undefined, false);
  }
  for (const [pid, sig] of Object.entries(affinity?.cartSignals ?? {})) {
    const decay = recencyDecay(sig.lastAt, now);
    upsertAnchor(pid, 0.85 * Math.min(2, sig.count) * (0.4 + 0.6 * decay), undefined, false);
  }

  // Keep top 12 strongest interest anchors so recommendations stay focused on core taste
  const topAnchors = Array.from(anchorMap.values())
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 12);

  // Category browsing weights
  const categoryInterest = new Map<string, number>();
  for (const c of catVisitsList) {
    const decay = recencyDecay(c.lastVisitedAt, now);
    const w = Math.log2(c.visitCount + 1) * (0.45 + 0.55 * decay);
    categoryInterest.set(c.category, (categoryInterest.get(c.category) ?? 0) + w);
  }
  for (const anchor of topAnchors) {
    categoryInterest.set(
      anchor.category,
      (categoryInterest.get(anchor.category) ?? 0) + anchor.weight * 0.9,
    );
  }

  const maxCatInterest = Math.max(1, ...categoryInterest.values());

  // Score every active product
  const scored = activeProducts.map((product) => {
    const metrics = metricsMap.get(product.id);
    const baseSmart = metrics?.smartScore ?? 40;
    const pTokens = tokensByProductId.get(product.id) ?? new Set<string>();

    let personalScore = 0;

    // A. Direct most-visited product boost (surfaces the user's top visited items directly)
    const visitRecord = affinity?.visits[product.id];
    if (visitRecord) {
      const decay = recencyDecay(visitRecord.lastVisitedAt, now);
      personalScore += (42 + Math.min(68, Math.log2(visitRecord.visitCount + 1) * 28)) * (0.45 + 0.55 * decay);
    }

    // B. Brand, model, SKU series, category & price-tier similarity against top interest anchors
    let bestSimilarity = 0;
    let cumulativeSimilarity = 0;

    for (const anchor of topAnchors) {
      if (anchor.productId === product.id) continue;

      let pairSim = 0;

      // Token overlap (brand / origin / product model / SKU family)
      let overlapIdf = 0;
      let anchorTotalIdf = 0;
      for (const tok of anchor.tokens) {
        const w = tokenIdf(tok);
        anchorTotalIdf += w;
        if (pTokens.has(tok)) {
          overlapIdf += w;
        }
      }
      if (anchorTotalIdf > 0 && overlapIdf > 0) {
        const tokenRatio = Math.min(1, overlapIdf / Math.max(2.2, anchorTotalIdf * 0.55));
        pairSim += tokenRatio * 56;
      }

      // Same category boost
      if (product.category === anchor.category) {
        pairSim += 28;
      } else if (COMPLEMENTARY_CATEGORIES[anchor.category]?.includes(product.category)) {
        pairSim += 11;
      }

      // Price-tier proximity (similar budget/segment)
      if (anchor.price > 0 && product.price > 0) {
        const ratio = Math.min(anchor.price, product.price) / Math.max(anchor.price, product.price);
        if (ratio >= 0.55) {
          pairSim += (ratio - 0.55) * 16;
        }
      }

      // Women-craft artisanal affinity
      if (anchor.isWomenCraft && product.isWomenCraft) {
        pairSim += 8;
      }

      const weightedSim = pairSim * Math.min(2.6, anchor.weight);
      if (weightedSim > bestSimilarity) {
        bestSimilarity = weightedSim;
      }
      cumulativeSimilarity += weightedSim * 0.25;
    }

    // Combine strongest single-item match + multi-anchor reinforcement (capped to avoid runaway)
    personalScore += Math.min(108, bestSimilarity * 0.85 + cumulativeSimilarity);

    // C. Category exploration boost (for users who browsed specific category pages)
    const catWeight = categoryInterest.get(product.category) ?? 0;
    if (catWeight > 0) {
      personalScore += (catWeight / maxCatInterest) * 20;
    }

    // D. Wishlist nudge
    if (wishlistIds.has(product.id)) {
      personalScore += 18;
    }

    // Out-of-stock products are always demoted below sellable items
    const stockPenalty = product.stock > 0 ? 0 : -500;
    const totalScore = personalScore + baseSmart * 0.35 + stockPenalty;

    return {
      product,
      totalScore,
      personalScore,
      isDirectVisit: Boolean(visitRecord),
    };
  });

  scored.sort((a, b) => b.totalScore - a.totalScore);

  // Subtle diversity pass: avoid showing more than 4 consecutive direct-visited items before
  // mixing in brand/model-similar discoveries so the 2 rows feel both familiar and discovery-rich
  const directItems = scored.filter((s) => s.isDirectVisit && s.product.stock > 0);
  const similarItems = scored.filter((s) => !s.isDirectVisit && s.product.stock > 0);
  const outOfStockItems = scored.filter((s) => s.product.stock <= 0);

  if (directItems.length > 0 && similarItems.length > 0) {
    // Interleave naturally: keep top 2 visited + similar matches in high-score order,
    // ensuring at least half of the 2-row shelf surfaces similar brand/model recommendations
    const merged: Product[] = [];
    let dIdx = 0;
    let sIdx = 0;

    while (dIdx < directItems.length || sIdx < similarItems.length) {
      // Take up to 1 direct item and 1-2 similar items based on relative score
      const nextDirect = directItems[dIdx];
      const nextSimilar = similarItems[sIdx];

      if (!nextDirect) {
        merged.push(nextSimilar.product);
        sIdx += 1;
        continue;
      }
      if (!nextSimilar) {
        merged.push(nextDirect.product);
        dIdx += 1;
        continue;
      }

      // Let highest-visited items lead first, then weave similar brand/model matches right alongside
      const directQuotaReached = dIdx >= Math.max(2, Math.ceil((merged.length + 1) * 0.45));
      if (!directQuotaReached && nextDirect.totalScore >= nextSimilar.totalScore * 0.92) {
        merged.push(nextDirect.product);
        dIdx += 1;
      } else {
        merged.push(nextSimilar.product);
        sIdx += 1;
      }
    }

    return {
      products: [...merged, ...outOfStockItems.map((o) => o.product)],
      hasPersonalSignals: true,
      visitedCount: visitsList.length,
    };
  }

  return {
    products: scored.map((s) => s.product),
    hasPersonalSignals: true,
    visitedCount: visitsList.length,
  };
}
