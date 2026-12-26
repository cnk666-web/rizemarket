import type { Product, ProductVariantOption } from '../types';

function parseLocalizedNumber(raw: string): number {
  const normalized = raw.replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * Extracts a comparable numeric measurement from a variant label.
 * Supports gram/kilogram, ml/litre, cm, piece counts (6'lı, 2'li, Tekli, etc.),
 * and coffee cup capacity (2-3 Fincanlık, 4-5 Fincanlık).
 */
function extractMeasure(label: string): { unit: string; value: number } | null {
  const lower = label.toLocaleLowerCase('tr-TR');

  // Weight: kg / g / gr / gram
  const weightMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(kg|kilo|kilogram|gr|gram|g)\b/);
  if (weightMatch) {
    const val = parseLocalizedNumber(weightMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      const unit = weightMatch[2];
      const grams = unit.startsWith('k') ? val * 1000 : val;
      return { unit: 'mass', value: grams };
    }
  }

  // Volume: L / lt / ml (for teapot like 0.9L/1.8L, sums volumes)
  const volMatches = [...lower.matchAll(/(\d+(?:[.,]\d+)?)\s*(ml|lt|litre|l)\b/g)];
  if (volMatches.length > 0) {
    let totalMl = 0;
    for (const m of volMatches) {
      const val = parseLocalizedNumber(m[1]);
      if (Number.isFinite(val) && val > 0) {
        totalMl += m[2] === 'ml' ? val : val * 1000;
      }
    }
    if (totalMl > 0) {
      return { unit: 'volume', value: totalMl };
    }
  }

  // Cup range: "2–3 Fincanlık" / "4-5 Fincanlık"
  const cupRange = lower.match(/(\d+)\s*[-–]\s*(\d+)\s*fincan/);
  if (cupRange) {
    const avg = (Number(cupRange[1]) + Number(cupRange[2])) / 2;
    if (Number.isFinite(avg) && avg > 0) {
      return { unit: 'cups', value: avg };
    }
  }

  // Diameter / single cm (e.g. "20 cm Sahan" vs "24 cm Aile Boyu")
  if (!lower.includes('×') && !lower.includes('x')) {
    const cmMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*cm\b/);
    if (cmMatch) {
      const val = parseLocalizedNumber(cmMatch[1]);
      if (Number.isFinite(val) && val > 0) {
        return { unit: 'diameter', value: val };
      }
    }
  }

  // Piece / pack count: "6’lı", "12'li", "2'li", "Tekli"
  const packMatch = lower.match(/(\d+)\s*(?:’|')?(?:lı|li|lu|lü)\b/);
  if (packMatch) {
    const val = Number(packMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      return { unit: 'count', value: val };
    }
  }
  if (/\btekli\b/.test(lower) || /\bsomun\b/.test(lower)) {
    return { unit: 'count', value: 1 };
  }

  return null;
}

function roundRetailPrice(rawPrice: number): number {
  const safe = Math.max(1, rawPrice);
  if (safe >= 1000) {
    return Math.max(10, Math.round(safe / 10) * 10);
  }
  if (safe >= 100) {
    return Math.max(5, Math.round(safe / 5) * 5);
  }
  return Math.max(1, Math.round(safe));
}

/**
 * Estimates a realistic retail price for a variant relative to the first/base variant.
 * Applies a realistic bulk/family-size unit discount (~4% to ~6%) when scaling up.
 */
export function estimateVariantPrice(
  label: string,
  baseLabel: string,
  basePrice: number,
  index: number,
): number {
  const cleanBase = Math.max(1, Math.round(Number(basePrice) || 1));
  if (index === 0 || label.trim().toLocaleLowerCase('tr-TR') === baseLabel.trim().toLocaleLowerCase('tr-TR')) {
    return cleanBase;
  }

  const baseMeasure = extractMeasure(baseLabel);
  const currMeasure = extractMeasure(label);

  if (baseMeasure && currMeasure && baseMeasure.unit === currMeasure.unit && baseMeasure.value > 0) {
    const ratio = currMeasure.value / baseMeasure.value;
    if (Math.abs(ratio - 1) < 0.02) {
      // Same weight/size (e.g. "500 g Tuzlu" vs "500 g Tuzsuz" or "350 g Şekersiz" vs "350 g Bal Tatlı")
      const lower = label.toLocaleLowerCase('tr-TR');
      if (lower.includes('bal tatlı') || lower.includes('ballı') || lower.includes('özel')) {
        return roundRetailPrice(cleanBase * 1.07);
      }
      return cleanBase;
    }

    if (baseMeasure.unit === 'diameter') {
      // Copper cookware material/craftsmanship scales slightly above linear diameter ratio
      return roundRetailPrice(cleanBase * Math.pow(ratio, 1.35));
    }

    if (baseMeasure.unit === 'volume' || baseMeasure.unit === 'cups') {
      return roundRetailPrice(cleanBase * Math.pow(ratio, 0.85));
    }

    if (ratio > 1) {
      const bulkFactor = ratio >= 1.9 ? 0.94 : ratio >= 1.45 ? 0.96 : 0.98;
      return roundRetailPrice(cleanBase * ratio * bulkFactor);
    }

    return roundRetailPrice(cleanBase * ratio * 1.05);
  }

  const lower = label.toLocaleLowerCase('tr-TR');
  if (
    lower.includes('aile') ||
    lower.includes('büyük') ||
    lower.includes('özel set') ||
    lower.includes('kalın örgü')
  ) {
    return roundRetailPrice(cleanBase * 1.18);
  }
  if (lower.includes('2’li') || lower.includes("2'li") || lower.includes('ikili')) {
    return roundRetailPrice(cleanBase * 1.85);
  }

  return cleanBase;
}

/**
 * Generates normalized ProductVariantOption[] from variant labels, base price and base stock.
 * Used both as a fallback for legacy Firestore docs without variantOptions and in the Admin auto-fill tool.
 */
export function estimateVariantOptionsFromLabels(
  labels: string[],
  basePrice: number,
  baseStock: number,
): ProductVariantOption[] {
  const cleanLabels = labels
    .map((l) => l.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 8);
  const effectiveLabels = cleanLabels.length > 0 ? cleanLabels : ['Standart'];
  const baseLabel = effectiveLabels[0];
  const cleanBasePrice = Math.max(1, Math.round(Number(basePrice) || 1));
  const cleanBaseStock = Math.max(0, Math.round(Number(baseStock) || 0));

  return effectiveLabels.map((label, idx) => ({
    label,
    price: estimateVariantPrice(label, baseLabel, cleanBasePrice, idx),
    stock: idx === 0 ? cleanBaseStock : cleanBaseStock > 0 ? Math.max(1, Math.round(cleanBaseStock * 0.65)) : 0,
  }));
}

/**
 * Hydrates missing variantOptions for a product loaded from Firestore, preferring curated seed
 * price ratios if the product matches a seed item with the same variant labels, and otherwise
 * computing proportional prices from weight/size/pack labels.
 */
export function hydrateProductVariantOptions(
  product: Product,
  seedMatch?: Product | null,
): ProductVariantOption[] {
  const explicit = Array.isArray(product.variantOptions)
    ? product.variantOptions
        .filter((opt) => opt && typeof opt.label === 'string' && opt.label.trim().length > 0 && Number(opt.price) > 0)
        .map((opt) => ({
          label: opt.label.trim().slice(0, 60),
          price: Math.max(1, Math.round(Number(opt.price))),
          stock: Math.max(0, Math.round(Number(opt.stock) || 0)),
        }))
        .slice(0, 8)
    : [];

  const declaredLabels = Array.isArray(product.variants)
    ? product.variants.map((v) => String(v || '').trim().slice(0, 60)).filter(Boolean).slice(0, 8)
    : [];

  // If explicit options already cover all declared variants (or no extra variants exist), use them directly.
  if (explicit.length > 0) {
    if (declaredLabels.length <= explicit.length) {
      return explicit;
    }
    const existingMap = new Map(explicit.map((o) => [o.label, o]));
    const baseLabel = explicit[0].label;
    const basePrice = explicit[0].price;
    return declaredLabels.map((label, idx) => {
      const found = existingMap.get(label);
      if (found) return found;
      return {
        label,
        price: estimateVariantPrice(label, baseLabel, basePrice, idx),
        stock: product.stock > 0 ? Math.max(1, Math.round(product.stock * 0.65)) : 0,
      };
    });
  }

  const effectiveLabels = declaredLabels.length > 0 ? declaredLabels : ['Standart'];

  // If a seed product exists with curated variantOptions for these labels, preserve its exact
  // pricing (or scale proportionally if admin changed the base price in Firestore).
  if (seedMatch?.variantOptions && seedMatch.variantOptions.length > 0 && seedMatch.price > 0) {
    const seedMap = new Map(seedMatch.variantOptions.map((o) => [o.label, o]));
    const allMatched = effectiveLabels.every((lbl) => seedMap.has(lbl));
    if (allMatched) {
      const priceScale = product.price > 0 ? product.price / seedMatch.price : 1;
      const isSameBasePrice = Math.abs(priceScale - 1) < 0.005;
      return effectiveLabels.map((label, idx) => {
        const seedOpt = seedMap.get(label)!;
        const scaledPrice = isSameBasePrice
          ? seedOpt.price
          : idx === 0
            ? Math.max(1, Math.round(product.price))
            : roundRetailPrice(seedOpt.price * priceScale);
        const stockRatio = seedMatch.stock > 0 ? seedOpt.stock / seedMatch.stock : 0.65;
        const scaledStock =
          idx === 0
            ? Math.max(0, Math.round(product.stock))
            : product.stock > 0
              ? Math.max(1, Math.round(product.stock * stockRatio))
              : 0;
        return {
          label,
          price: scaledPrice,
          stock: scaledStock,
        };
      });
    }
  }

  return estimateVariantOptionsFromLabels(effectiveLabels, product.price, product.stock);
}

/**
 * Always returns a non-empty, normalized list of ProductVariantOption for any product.
 */
export function getProductVariantOptions(product: Product): ProductVariantOption[] {
  return hydrateProductVariantOptions(product);
}

export function getPrimaryVariantLabel(product: Product): string {
  const options = getProductVariantOptions(product);
  return options[0]?.label || product.variants[0] || 'Standart';
}

export function getVariantOption(
  product: Product,
  variantLabel?: string,
): ProductVariantOption {
  const options = getProductVariantOptions(product);
  if (variantLabel) {
    const matched = options.find((opt) => opt.label === variantLabel);
    if (matched) return matched;
  }
  return options[0] || { label: 'Standart', price: Math.max(1, Math.round(product.price || 1)), stock: Math.max(0, Math.round(product.stock || 0)) };
}

export function getVariantPrice(product: Product, variantLabel?: string): number {
  return getVariantOption(product, variantLabel).price;
}

export function getVariantStock(product: Product, variantLabel?: string): number {
  return getVariantOption(product, variantLabel).stock;
}

/**
 * Proportionally scales compareAtPrice when viewing a larger/different variant so discount badges
 * stay accurate across all sizes.
 */
export function getVariantCompareAtPrice(
  product: Product,
  variantLabel?: string,
): number | undefined {
  if (!product.compareAtPrice || product.compareAtPrice <= 0) return undefined;
  const basePrice = Math.max(1, product.price || 1);
  if (product.compareAtPrice <= basePrice) return undefined;

  const variantPrice = getVariantPrice(product, variantLabel);
  if (variantPrice === basePrice) return product.compareAtPrice;

  const ratio = product.compareAtPrice / basePrice;
  const scaled = roundRetailPrice(variantPrice * ratio);
  return scaled > variantPrice ? scaled : undefined;
}

export function getProductPriceRange(product: Product): {
  min: number;
  max: number;
  hasRange: boolean;
} {
  const options = getProductVariantOptions(product);
  if (options.length === 0) {
    const p = Math.max(1, Math.round(product.price || 1));
    return { min: p, max: p, hasRange: false };
  }
  let min = Infinity;
  let max = -Infinity;
  for (const opt of options) {
    if (opt.price < min) min = opt.price;
    if (opt.price > max) max = opt.price;
  }
  return {
    min: Number.isFinite(min) ? min : product.price,
    max: Number.isFinite(max) ? max : product.price,
    hasRange: max > min,
  };
}
