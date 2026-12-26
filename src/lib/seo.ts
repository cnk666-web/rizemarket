import type { ActiveView, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { getProductGallery } from './productGallery';
import { getProductPriceRange, getProductVariantOptions } from './productVariants';

const DEFAULT_TITLE = 'Rizeden.net – Rize Yöresel Ürünler, Bal, Peynir ve Çay';
const DEFAULT_DESCRIPTION =
  'Rizeden.net ile Rize yaylalarından katkısız Anzer balı, yayık köy tereyağı, kolot peyniri, ilk hasat çay ve hediyelikler soğuk zincirle kapınızda.';
const DEFAULT_IMAGE = '/src/assets/images/hero_rize_terraces_1798097706342.jpg';

const DYNAMIC_JSONLD_ID = 'dynamic-seo-jsonld';

function ensureMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function ensureCanonical(href: string) {
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

function setDynamicJsonLd(payload: Record<string, unknown> | null) {
  const existing = document.getElementById(DYNAMIC_JSONLD_ID);
  if (!payload) {
    existing?.remove();
    return;
  }
  const script = existing || document.createElement('script');
  script.id = DYNAMIC_JSONLD_ID;
  script.setAttribute('type', 'application/ld+json');
  script.textContent = JSON.stringify(payload);
  if (!existing) {
    document.head.appendChild(script);
  }
}

export function buildViewPath(
  view: ActiveView,
  opts?: { productId?: string | null; category?: 'Tümü' | ProductCategory; trackingCode?: string | null },
): string {
  switch (view) {
    case 'catalog':
      if (opts?.category && opts.category !== 'Tümü') {
        return `/urunler?kategori=${encodeURIComponent(opts.category)}`;
      }
      return '/urunler';
    case 'product':
      return opts?.productId ? `/urun/${encodeURIComponent(opts.productId)}` : '/urunler';
    case 'advisor':
      return '/danisman';
    case 'about':
      return '/hakkimizda';
    case 'women-project':
      return '/kadin-emegi';
    case 'cart':
      return '/sepet';
    case 'orders':
      if (opts?.trackingCode) {
        return `/siparisler?kod=${encodeURIComponent(opts.trackingCode)}`;
      }
      return '/siparisler';
    case 'admin':
      return '/yonetim';
    case 'account':
      return '/hesabim';
    default:
      return '/';
  }
}

export function parseInitialRoute(pathname: string, search: string): {
  view: ActiveView;
  productId: string | null;
  category: 'Tümü' | ProductCategory;
  trackingCode: string | null;
} {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const rawCat = params.get('kategori')?.trim();
  const rawCode = params.get('kod')?.trim() || null;
  const category: 'Tümü' | ProductCategory =
    rawCat && rawCat.length >= 2 && rawCat.length <= 60 ? rawCat : 'Tümü';

  if (cleanPath.startsWith('/urun/')) {
    const id = decodeURIComponent(cleanPath.slice('/urun/'.length));
    if (id) return { view: 'product', productId: id, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/urunler') {
    return { view: 'catalog', productId: null, category, trackingCode: null };
  }
  if (cleanPath === '/danisman') {
    return { view: 'advisor', productId: null, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/hakkimizda') {
    return { view: 'about', productId: null, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/kadin-emegi') {
    return { view: 'women-project', productId: null, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/sepet') {
    return { view: 'cart', productId: null, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/siparisler' || cleanPath === '/siparis-takip') {
    return { view: 'orders', productId: null, category: 'Tümü', trackingCode: rawCode };
  }
  if (cleanPath === '/yonetim') {
    return { view: 'admin', productId: null, category: 'Tümü', trackingCode: null };
  }
  if (cleanPath === '/hesabim') {
    return { view: 'account', productId: null, category: 'Tümü', trackingCode: null };
  }
  return { view: 'store', productId: null, category: 'Tümü', trackingCode: null };
}

export function applySeoForView(params: {
  view: ActiveView;
  activeProduct: Product | null;
  selectedCategory: 'Tümü' | ProductCategory;
  products: Product[];
}) {
  const { view, activeProduct, selectedCategory, products } = params;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rizeden.net';
  const toAbs = (url: string) =>
    url.startsWith('http') ? url : `${origin}${url.startsWith('/') ? '' : '/'}${url}`;

  const privateView =
    view === 'cart' || view === 'orders' || view === 'admin' || view === 'account';

  let title = DEFAULT_TITLE;
  let description = DEFAULT_DESCRIPTION;
  let ogType = 'website';
  let image = toAbs(DEFAULT_IMAGE);
  let canonical = `${origin}${buildViewPath(view, { productId: activeProduct?.id, category: selectedCategory })}`;
  let jsonLd: Record<string, unknown> | null = null;

  if (view === 'product' && activeProduct) {
    const gallery = getProductGallery(activeProduct).map((s) => toAbs(s.url));
    title = `${activeProduct.title} | Rizeden.net`;
    description = activeProduct.description.slice(0, 158);
    ogType = 'product';
    image = gallery[0] || toAbs(DEFAULT_IMAGE);
    const variantOptions = getProductVariantOptions(activeProduct);
    const priceRange = getProductPriceRange(activeProduct);
    const shippingFee = priceRange.min >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
    const anyVariantInStock = variantOptions.some((o) => o.stock > 0);
    const baseShippingDetails = {
      '@type': 'OfferShippingDetails',
      shippingRate: {
        '@type': 'MonetaryAmount',
        value: shippingFee,
        currency: 'TRY',
      },
      shippingDestination: {
        '@type': 'DefinedRegion',
        addressCountry: 'TR',
      },
    };
    const offersSchema = priceRange.hasRange
      ? {
          '@type': 'AggregateOffer',
          url: canonical,
          priceCurrency: 'TRY',
          lowPrice: priceRange.min,
          highPrice: priceRange.max,
          offerCount: variantOptions.length,
          availability: anyVariantInStock
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
          offers: variantOptions.map((opt) => ({
            '@type': 'Offer',
            name: `${activeProduct.title} – ${opt.label}`,
            url: canonical,
            priceCurrency: 'TRY',
            price: opt.price,
            availability:
              opt.stock > 0
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            itemCondition: 'https://schema.org/NewCondition',
            seller: {
              '@type': 'Organization',
              name: 'Rizeden.net',
            },
            shippingDetails: {
              ...baseShippingDetails,
              shippingRate: {
                '@type': 'MonetaryAmount',
                value: opt.price >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE,
                currency: 'TRY',
              },
            },
          })),
        }
      : {
          '@type': 'Offer',
          url: canonical,
          priceCurrency: 'TRY',
          price: priceRange.min,
          availability: anyVariantInStock
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
          itemCondition: 'https://schema.org/NewCondition',
          seller: {
            '@type': 'Organization',
            name: 'Rizeden.net',
          },
          shippingDetails: baseShippingDetails,
        };

    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Product',
          name: activeProduct.title,
          sku: activeProduct.sku,
          description: activeProduct.description,
          category: activeProduct.category,
          material: activeProduct.material,
          image: gallery,
          brand: {
            '@type': 'Brand',
            name: 'Rizeden.net',
          },
          offers: offersSchema,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${origin}/` },
            {
              '@type': 'ListItem',
              position: 2,
              name: activeProduct.category,
              item: `${origin}/urunler?kategori=${encodeURIComponent(activeProduct.category)}`,
            },
            { '@type': 'ListItem', position: 3, name: activeProduct.title, item: canonical },
          ],
        },
      ],
    };
  } else if (view === 'catalog') {
    const label = selectedCategory === 'Tümü' ? 'Tüm Rize Yöresel Ürünleri' : selectedCategory;
    title = `${label} | Rizeden.net`;
    description =
      selectedCategory === 'Tümü'
        ? 'Rize yaylalarından 50’den fazla hakiki yöresel ürünü, taze meyveleri ve Rizespor aksesuarlarını kategori, fiyat ve kargo avantajına göre filtreleyin.'
        : `${selectedCategory} kategorisindeki doğal ve özgün Rize ürünlerini karşılaştırın, ₺1.500+ ücretsiz kargo avantajıyla sipariş verin.`;

    const listed = products
      .filter((p) => p.active && (selectedCategory === 'Tümü' || p.category === selectedCategory))
      .slice(0, 20);

    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          name: label,
          description,
          url: canonical,
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: listed.length,
            itemListElement: listed.map((p, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              url: `${origin}/urun/${encodeURIComponent(p.id)}`,
              name: p.title,
            })),
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${origin}/` },
            { '@type': 'ListItem', position: 2, name: 'Ürünler', item: `${origin}/urunler` },
            ...(selectedCategory !== 'Tümü'
              ? [{ '@type': 'ListItem', position: 3, name: selectedCategory, item: canonical }]
              : []),
          ],
        },
      ],
    };
  } else if (view === 'advisor') {
    title = 'Alışveriş ve Hediye Sepeti Danışmanı | Rizeden.net';
    description =
      'Kahvaltı sofrası, mıhlama veya bütçenize uygun Rize yöresel ürünlerini ve hediye sepetlerini akıllı danışmanımızla saniyeler içinde seçin.';
  } else if (view === 'about') {
    title = 'Hakkımızda – Hikâyemiz ve Yöresel Güvence | Rizeden.net';
    description =
      'Rize yaylalarından doğrudan sofranıza soğuk zincir güvencesi, %100 doğal üretim ilkelerimiz ve yerel üretici iş birliklerimiz.';
    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'AboutPage',
          name: 'Hakkımızda – Rizeden.net Hikâyemiz',
          description,
          url: canonical,
          primaryImageOfPage: image,
          isPartOf: {
            '@type': 'WebSite',
            name: 'Rizeden.net',
            url: `${origin}/`,
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${origin}/` },
            { '@type': 'ListItem', position: 2, name: 'Hakkımızda', item: canonical },
          ],
        },
      ],
    };
  } else if (view === 'women-project') {
    title = 'Kadın Emeği Destek Projesi – Girişimci Kadınların Yöresel Ürünleri | Rizeden.net';
    description =
      'Rize’deki girişimci kadınların ve kadın kooperatiflerinin el emeği yöresel ürünlerini doğrudan satın alıyor, soğuk zincirle tüm Türkiye’ye ulaştırıyoruz.';
    image = toAbs('/src/assets/images/women_project_hero_1798229213709.jpg');
    jsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: 'Kadın Emeği Destek Projesi',
          description,
          url: canonical,
          primaryImageOfPage: image,
          isPartOf: {
            '@type': 'WebSite',
            name: 'Rizeden.net',
            url: `${origin}/`,
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${origin}/` },
            { '@type': 'ListItem', position: 2, name: 'Kadın Emeği', item: canonical },
          ],
        },
      ],
    };
  } else if (view === 'cart') {
    title = 'Sepetim | Rizeden.net';
    canonical = `${origin}/sepet`;
  } else if (view === 'orders') {
    title = 'Siparişlerim | Rizeden.net';
    canonical = `${origin}/siparisler`;
  } else if (view === 'account') {
    title = 'Hesabım | Rizeden.net';
    canonical = `${origin}/hesabim`;
  } else if (view === 'admin') {
    title = 'Mağaza Yönetimi | Rizeden.net';
    canonical = `${origin}/yonetim`;
  }

  document.title = title;
  ensureMeta('name', 'description', description);
  ensureMeta(
    'name',
    'robots',
    privateView
      ? 'noindex, nofollow'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
  );
  ensureMeta('property', 'og:type', ogType);
  ensureMeta('property', 'og:title', title);
  ensureMeta('property', 'og:description', description);
  ensureMeta('property', 'og:url', canonical);
  ensureMeta('property', 'og:image', image);
  ensureMeta('name', 'twitter:title', title);
  ensureMeta('name', 'twitter:description', description);
  ensureMeta('name', 'twitter:image', image);
  ensureCanonical(canonical);
  setDynamicJsonLd(jsonLd);
}
