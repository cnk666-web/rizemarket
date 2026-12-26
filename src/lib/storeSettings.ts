import type { HeroSlideSetting, StoreSettings } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { isSafeHttpUrl } from './validation';

export const DEFAULT_HERO_SLIDES: HeroSlideSetting[] = [
  {
    id: 1,
    kicker: 'Rize Yaylalarından · %100 Doğal',
    title: '%100 Doğal, Katkısız Üretim',
    subtitle:
      'Anzer yayla balı, köy tereyağı, kolot peyniri ve ilk hasat çay doğrudan Rize üreticisinden sofranıza.',
    imageUrl: '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    ctaLabel: 'Ürünleri Keşfet',
    iconKey: 'badge',
    actionType: 'scroll',
  },
  {
    id: 2,
    kicker: 'Taze Teslimat · Soğuk Zincir',
    title: 'Peynir ve Tereyağında Soğuk Zincir',
    subtitle:
      'Tüm süt ürünleri özel yalıtımlı kutuda ve buz akülü paketleme ile tazeliğini koruyarak kapınıza ulaşır.',
    imageUrl: '/src/assets/images/banner_cold_chain_1798115928316.jpg',
    ctaLabel: 'Peynir & Tereyağı',
    iconKey: 'snowflake',
    actionType: 'category',
    targetCategory: 'Peynir & Tereyağı',
  },
  {
    id: 3,
    kicker: 'Ücretsiz Kargo · ₺1.500 ve Üzeri',
    title: '₺1.500+ Tüm Siparişlerde Ücretsiz Kargo',
    subtitle:
      'Türkiye’nin dört bir yanına özenle hazırlanmış, darbe korumalı ve hızlı kargo avantajı.',
    imageUrl: '/src/assets/images/banner_free_shipping_1798115927099.jpg',
    ctaLabel: 'Alışverişe Başla',
    iconKey: 'truck',
    actionType: 'scroll',
  },
  {
    id: 4,
    kicker: 'Rize Bahçelerinden · Dalından Taze',
    title: 'Mandalina, Kivi ve Taze Rize Meyveleri',
    subtitle:
      'Derepazarı mandalinası, Pazar kivisi, İkizdere likapası ve karayemiş havalandırmalı kasalarda kapınızda.',
    imageUrl: '/src/assets/images/rize_fresh_mandarin_kiwi_1798154253677.jpg',
    ctaLabel: 'Taze Meyveleri Gör',
    iconKey: 'apple',
    actionType: 'category',
    targetCategory: 'Taze Meyve',
  },
  {
    id: 5,
    kicker: 'Yeşil-Mavi Tutku · Forma Hariç Aksesuarlar',
    title: 'Rizespor Taraftar Köşesi',
    subtitle:
      'Tribün atkısı, kışlık bere-boyunluk, seramik kupa, Atmaca anahtarlık ve bayrak seçkisiyle Rize ruhu hep yanınızda.',
    imageUrl: '/src/assets/images/rizespor_scarf_beanie_1798154255092.jpg',
    ctaLabel: 'Rizespor Ürünleri',
    iconKey: 'flag',
    actionType: 'category',
    targetCategory: 'Rizespor',
  },
];

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
  standardShippingFee: STANDARD_SHIPPING_FEE,
  announcementEnabled: false,
  announcementText: '1.500 TL ve üzeri siparişlerde soğuk zincir korumalı ücretsiz kargo!',
  contactPhone: '+90 464 217 00 53',
  contactEmail: 'info@rizeden.net',
  contactAddress: 'Merkez Mahallesi, Atatürk Caddesi No:53, Rize',
  instagramUrl: '',
  heroSlides: DEFAULT_HERO_SLIDES,
  updatedAt: null,
};

const VALID_ICON_KEYS = new Set(['badge', 'snowflake', 'truck', 'apple', 'flag', 'sparkles']);
const VALID_ACTION_TYPES = new Set(['scroll', 'product', 'category', 'advisor']);

export function normalizeStoreSettings(raw: Record<string, unknown> | undefined | null): StoreSettings {
  if (!raw) return DEFAULT_STORE_SETTINGS;
  const freeShippingThreshold =
    typeof raw.freeShippingThreshold === 'number' && Number.isFinite(raw.freeShippingThreshold) && raw.freeShippingThreshold >= 0
      ? raw.freeShippingThreshold
      : DEFAULT_STORE_SETTINGS.freeShippingThreshold;
  const standardShippingFee =
    typeof raw.standardShippingFee === 'number' && Number.isFinite(raw.standardShippingFee) && raw.standardShippingFee >= 0
      ? raw.standardShippingFee
      : DEFAULT_STORE_SETTINGS.standardShippingFee;

  const parsedSlides: HeroSlideSetting[] = Array.isArray(raw.heroSlides)
    ? raw.heroSlides
        .map((item, idx): HeroSlideSetting | null => {
          if (!item || typeof item !== 'object') return null;
          const s = item as Record<string, unknown>;
          const title = typeof s.title === 'string' ? s.title.trim() : '';
          if (!title) return null;
          const imageUrl = typeof s.imageUrl === 'string' && isSafeHttpUrl(s.imageUrl) ? s.imageUrl.trim() : '';
          const iconKey =
            typeof s.iconKey === 'string' && VALID_ICON_KEYS.has(s.iconKey)
              ? (s.iconKey as HeroSlideSetting['iconKey'])
              : 'badge';
          const actionType =
            typeof s.actionType === 'string' && VALID_ACTION_TYPES.has(s.actionType)
              ? (s.actionType as HeroSlideSetting['actionType'])
              : 'scroll';
          return {
            id: typeof s.id === 'number' && Number.isInteger(s.id) && s.id >= 1 ? s.id : idx + 1,
            kicker: typeof s.kicker === 'string' ? s.kicker.slice(0, 80) : '',
            title: title.slice(0, 140),
            subtitle: typeof s.subtitle === 'string' ? s.subtitle.slice(0, 260) : '',
            imageUrl,
            ctaLabel:
              typeof s.ctaLabel === 'string' && s.ctaLabel.trim()
                ? s.ctaLabel.trim().slice(0, 60)
                : 'Keşfet',
            iconKey,
            actionType,
            ...(typeof s.targetCategory === 'string' && s.targetCategory.trim()
              ? { targetCategory: s.targetCategory.trim().slice(0, 60) }
              : {}),
          };
        })
        .filter((x): x is HeroSlideSetting => x !== null)
    : DEFAULT_HERO_SLIDES;

  return {
    freeShippingThreshold,
    standardShippingFee,
    announcementEnabled: raw.announcementEnabled === true,
    announcementText:
      typeof raw.announcementText === 'string'
        ? raw.announcementText.slice(0, 200)
        : DEFAULT_STORE_SETTINGS.announcementText,
    contactPhone:
      typeof raw.contactPhone === 'string'
        ? raw.contactPhone.slice(0, 40)
        : DEFAULT_STORE_SETTINGS.contactPhone,
    contactEmail:
      typeof raw.contactEmail === 'string'
        ? raw.contactEmail.slice(0, 160)
        : DEFAULT_STORE_SETTINGS.contactEmail,
    contactAddress:
      typeof raw.contactAddress === 'string'
        ? raw.contactAddress.slice(0, 240)
        : DEFAULT_STORE_SETTINGS.contactAddress,
    instagramUrl:
      typeof raw.instagramUrl === 'string' && isSafeHttpUrl(raw.instagramUrl)
        ? raw.instagramUrl.trim().slice(0, 240)
        : '',
    heroSlides: parsedSlides.length > 0 ? parsedSlides : DEFAULT_HERO_SLIDES,
    updatedAt:
      raw.updatedAt && typeof (raw.updatedAt as { toDate?: () => Date }).toDate === 'function'
        ? (raw.updatedAt as { toDate: () => Date }).toDate()
        : null,
  };
}
