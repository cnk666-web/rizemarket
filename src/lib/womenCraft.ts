import type { Product } from '../types';

export type WomenCraftKey = 'feretiko' | 'pantry' | 'bakery' | 'tea';

export const CURATED_WOMEN_CRAFT_BY_ID: Record<string, WomenCraftKey> = {
  'kackar-feretiko-ortu': 'feretiko',
  'rize-feretiko-sal': 'feretiko',
  'rize-feretiko-pecete': 'feretiko',
  'rize-hediye-sepeti': 'feretiko',
  'rize-likapa-receli': 'pantry',
  'rize-karadut-pekmezi': 'pantry',
  'rize-findik-ezmesi': 'pantry',
  'rize-fasulye-tursusu': 'pantry',
  'rize-laz-boregi': 'bakery',
  'rize-eniste-lokumu': 'bakery',
  'rize-findikli-pestil': 'bakery',
  'rize-organik-cay': 'tea',
  'kackar-ihlamur-kekik': 'tea',
};

export function classifyWomenCraftProduct(product: Product): WomenCraftKey | null {
  if (product.isWomenCraft === false) return null;
  if (CURATED_WOMEN_CRAFT_BY_ID[product.id]) {
    return CURATED_WOMEN_CRAFT_BY_ID[product.id];
  }
  const hay = `${product.title} ${product.badge} ${product.description}`.toLocaleLowerCase('tr-TR');
  const isWomenMentioned =
    product.isWomenCraft === true ||
    hay.includes('kadın') ||
    hay.includes('kooperatif') ||
    hay.includes('el emeği');
  if (!isWomenMentioned) return null;

  if (hay.includes('feretiko') || hay.includes('dokuma') || product.category === 'Hediyelik Eşya') {
    return 'feretiko';
  }
  if (product.category === 'Yöresel Tatlı & Fırın') {
    return 'bakery';
  }
  if (product.category === 'Rize Çayı') {
    return 'tea';
  }
  return 'pantry';
}

export function isWomenCraftProduct(product: Product): boolean {
  if (product.isWomenCraft === true) return true;
  if (product.isWomenCraft === false) return false;
  return classifyWomenCraftProduct(product) !== null;
}
