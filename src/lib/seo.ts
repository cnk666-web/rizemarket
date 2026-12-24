import type { ActiveView, Product, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { getProductGallery } from './productGallery';

const DEFAULT_TITLE = 'rizemarket.net – Rize Yöresel Ürünler, Bal, Peynir ve Çay';
const DEFAULT_DESCRIPTION =
  'rizemarket.net ile Rize yaylalarından katkısız Anzer balı, yayık köy tereyağı, kolot peyniri, ilk hasat çay ve hediyelikler soğuk zincirle kapınızda.';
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
  opts?: { productId?: string | null; category?: 'Tümü' | ProductCategory },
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
    case 'cart':
      return '/sepet';
    case 'orders':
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
} {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const rawCat = params.get('kategori');
  const validCats: ProductCategory[] = [
    'Bal & Kahvaltılık',
    'Peynir & Tereyağı',
    'Rize Çayı',
    'Hediyelik Eşya',
  ];
  const category: 'Tümü' | ProductCategory =
    rawCat && validCats.includes(rawCat as ProductCategory) ? (rawCat as ProductCategory) : 'Tümü';

  if (cleanPath.startsWith('/urun/')) {
    const id = decodeURIComponent(cleanPath.slice('/urun/'.length));
    if (id) return { view: 'product', productId: id, category: 'Tümü' };
  }
  if (cleanPath === '/urunler') {
    return { view: 'catalog', productId: null, category };
  }
  if (cleanPath === '/danisman') {
    return { view: 'advisor', productId: null, category: 'Tümü' };
  }
  if (cleanPath === '/hakkimizda') {
    return { view: 'about', productId: null, category: 'Tümü' };
  }
  if (cleanPath === '/sepet') {
    return { view: 'cart', productId: null, category: 'Tümü' };
  }
  if (cleanPath === '/siparisler') {
    return { view: 'orders', productId: null, category: 'Tümü' };
  }
  if (cleanPath === '/yonetim') {
    return { view: 'admin', productId: null, category: 'Tümü' };
  }
  if (cleanPath === '/hesabim') {
    return { view: 'account', productId: null, category: 'Tümü' };
  }
  return { view: 'store', productId: null, category: 'Tümü' };
}

export function applySeoForView(params: {
  view: ActiveView;
  activeProduct: Product | null;
  selectedCategory: 'Tümü' | ProductCategory;
  products: Product[];
}) {
  const { view, activeProduct, selectedCategory, products } = params;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://rizemarket.net';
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
    title = `${activeProduct.title} | rizemarket.net`;
    description = activeProduct.description.slice(0, 158);
    ogType = 'product';
    image = gallery[0] || toAbs(DEFAULT_IMAGE);
    const shippingFee = activeProduct.price >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;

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
            name: 'rizemarket.net',
          },
          offers: {
            '@type': 'Offer',
            url: canonical,
            priceCurrency: 'TRY',
            price: activeProduct.price,
            availability:
              activeProduct.stock > 0
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock',
            itemCondition: 'https://schema.org/NewCondition',
            seller: {
              '@type': 'Organization',
              name: 'rizemarket.net',
            },
            shippingDetails: {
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
            },
          },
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
    title = `${label} | rizemarket.net`;
    description =
      selectedCategory === 'Tümü'
        ? 'Rize yaylalarından 30’dan fazla hakiki yöresel ürünü kategori, fiyat ve kargo avantajına göre filtreleyin ve güvenle sipariş verin.'
        : `${selectedCategory} kategorisindeki doğal ve katkısız Rize ürünlerini karşılaştırın, ₺1.500+ ücretsiz kargo avantajıyla sipariş verin.`;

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
    title = 'Alışveriş ve Hediye Sepeti Danışmanı | rizemarket.net';
    description =
      'Kahvaltı sofrası, mıhlama veya bütçenize uygun Rize yöresel ürünlerini ve hediye sepetlerini akıllı danışmanımızla saniyeler içinde seçin.';
  } else if (view === 'about') {
    title = 'Hikâyemiz ve Yöresel Güvence | rizemarket.net';
    description =
      'Rize yaylalarından doğrudan sofranıza soğuk zincir güvencesi, %100 doğal üretim ilkelerimiz ve yerel üretici iş birliklerimiz.';
  } else if (view === 'cart') {
    title = 'Sepetim | rizemarket.net';
    canonical = `${origin}/sepet`;
  } else if (view === 'orders') {
    title = 'Siparişlerim | rizemarket.net';
    canonical = `${origin}/siparisler`;
  } else if (view === 'account') {
    title = 'Hesabım | rizemarket.net';
    canonical = `${origin}/hesabim`;
  } else if (view === 'admin') {
    title = 'Mağaza Yönetimi | rizemarket.net';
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
