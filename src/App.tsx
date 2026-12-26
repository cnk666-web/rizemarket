import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from './lib/authClient';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from './lib/firestoreCompat';
import { Footer } from './components/Footer';
import type {
  ActiveView,
  AdminRole,
  CartItem,
  CategoryIconKey,
  CategoryRecord,
  Product,
  ProductCategory,
  ProductStatRecord,
  ProductVariantOption,
  StoreSettings,
  UserProfile,
} from './types';
import { ADMIN_EMAIL, DEFAULT_CATEGORIES, SEED_PRODUCTS } from './data/seedCatalog';
import { DEFAULT_STORE_SETTINGS, normalizeStoreSettings } from './lib/storeSettings';
import { VALID_ADMIN_ROLES, VALID_CATEGORY_ICONS } from './lib/validation';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import { installGlobalErrorListeners } from './lib/errorLogs';
import { Header } from './components/Header';
import { HeroBannerCarousel, type BannerSlide } from './components/HeroBannerCarousel';
import { StorefrontCollectionSection } from './components/StorefrontCollectionSection';
import { ProductDetailView } from './components/ProductDetailView';
import { CatalogView } from './components/CatalogView';
import { CartView } from './components/CartView';
import { AuthModal } from './components/AuthModal';
import { AccountView } from './components/AccountView';
import { AdvisorView } from './components/AdvisorView';
import { OrdersView } from './components/OrdersView';
import { AdminView } from './components/AdminView';
import { AboutView } from './components/AboutView';
import { WomenEntrepreneursView } from './components/WomenEntrepreneursView';
import { PageNavigationBar } from './components/PageNavigationBar';
import { applySeoForView, buildViewPath, parseInitialRoute } from './lib/seo';
import { getVariantOption, hydrateProductVariantOptions } from './lib/productVariants';
import {
  fetchTopProductStats,
  recordProductCartAdd,
  recordProductView,
} from './lib/productAnalytics';
import {
  loadUserAffinity,
  recordUserCartAffinity,
  recordUserCategoryVisit,
  recordUserProductVisit,
  type UserAffinityProfile,
} from './lib/userAffinity';

interface NavSnapshot {
  view: ActiveView;
  productId: string | null;
  category: 'Tümü' | ProductCategory;
}

function getNavLabel(snapshot: NavSnapshot): string {
  switch (snapshot.view) {
    case 'catalog':
      return snapshot.category !== 'Tümü' ? snapshot.category : 'Ürünler';
    case 'product':
      return 'Önceki Ürün';
    case 'advisor':
      return 'Alışveriş Danışmanı';
    case 'cart':
      return 'Sepetim';
    case 'orders':
      return 'Siparişlerim';
    case 'admin':
      return 'Yönetim Paneli';
    case 'account':
      return 'Hesabım';
    case 'about':
      return 'Hikâyemiz';
    case 'women-project':
      return 'Kadın Emeği';
    default:
      return 'Ana Sayfa';
  }
}

const CART_STORAGE_KEY = 'kackar_sepeti_cart_v1';

export default function App() {
  const [initialRoute] = useState(() =>
    typeof window !== 'undefined'
      ? parseInitialRoute(window.location.pathname, window.location.search)
      : {
          view: 'store' as ActiveView,
          productId: null,
          category: 'Tümü' as 'Tümü' | ProductCategory,
          trackingCode: null,
        },
  );

  const [activeView, setActiveView] = useState<ActiveView>(initialRoute.view);
  const [activeTrackingCode, setActiveTrackingCode] = useState<string | null>(
    initialRoute.trackingCode,
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [products, setProducts] = useState<Product[]>(SEED_PRODUCTS);
  const [catalogSynced, setCatalogSynced] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);

  const [categories, setCategories] = useState<CategoryRecord[]>(DEFAULT_CATEGORIES);
  const [categoriesSynced, setCategoriesSynced] = useState(false);
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [productStatsMap, setProductStatsMap] = useState<Record<string, ProductStatRecord>>({});
  const [userAffinity, setUserAffinity] = useState<UserAffinityProfile>(() => loadUserAffinity());
  const skipNextProductAnalyticsRef = useRef(false);
  const lastAffinityVisitRef = useRef<{ productId: string; at: number } | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<'Tümü' | ProductCategory>(
    initialRoute.category,
  );
  const [catalogSearchQuery, setCatalogSearchQuery] = useState('');

  const [activeProductId, setActiveProductId] = useState<string | null>(initialRoute.productId);
  const activeProduct = useMemo(
    () => (activeProductId ? products.find((p) => p.id === activeProductId) ?? null : null),
    [activeProductId, products],
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });
  const [wishlistIds, setWishlistIds] = useState<Set<string>>(new Set());
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0);
  const [toast, setToast] = useState('');

  const [isFirestoreAdmin, setIsFirestoreAdmin] = useState(false);
  const [firestoreAdminRole, setFirestoreAdminRole] = useState<AdminRole>('super_admin');
  const [adminCheckReady, setAdminCheckReady] = useState(false);

  const hasSelfHostedStaffRole = Boolean(
    user && VALID_ADMIN_ROLES.includes(user.role as AdminRole),
  );
  const isEmailAdmin = Boolean(
    user &&
      user.emailVerified &&
      (user.role === 'super_admin' || user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()),
  );
  const isAdmin = Boolean(
    user && user.emailVerified && (isEmailAdmin || hasSelfHostedStaffRole || isFirestoreAdmin),
  );
  const adminRole: AdminRole = isEmailAdmin
    ? 'super_admin'
    : hasSelfHostedStaffRole && user?.role
      ? (user.role as AdminRole)
      : firestoreAdminRole;

  // Startup connection check & Auth listener
  useEffect(() => {
    testConnection();
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Persist cart in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage errors
    }
  }, [cart]);

  // Reconcile persisted cart items with live catalog variant prices & stock
  useEffect(() => {
    if (products.length === 0) return;
    const byId = new Map(products.map((p) => [p.id, p]));
    setCart((prev) => {
      let changed = false;
      const next = prev.map((item) => {
        const matched = byId.get(item.productId);
        if (!matched) return item;
        const opt = getVariantOption(matched, item.variant);
        const nextMaxStock = opt.stock;
        const nextPrice = opt.price;
        if (
          item.unitPrice !== nextPrice ||
          item.maxStock !== nextMaxStock ||
          item.fromFirestore !== matched.fromFirestore
        ) {
          changed = true;
          return {
            ...item,
            unitPrice: nextPrice,
            maxStock: nextMaxStock,
            fromFirestore: matched.fromFirestore,
          };
        }
        return item;
      });
      return changed ? next : prev;
    });
  }, [products]);

  // In-app previous page history stack for reliable "Geri Dön" navigation
  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([]);
  const lastNavRef = useRef<NavSnapshot>({
    view: initialRoute.view,
    productId: initialRoute.productId,
    category: initialRoute.category,
  });
  const restoringNavRef = useRef(false);

  useEffect(() => {
    const prev = lastNavRef.current;
    const curr: NavSnapshot = {
      view: activeView,
      productId: activeProductId,
      category: selectedCategory,
    };
    const isSame =
      prev.view === curr.view &&
      prev.productId === curr.productId &&
      prev.category === curr.category;

    if (!isSame) {
      if (restoringNavRef.current) {
        restoringNavRef.current = false;
      } else {
        setNavHistory((stack) => {
          const next = [...stack, prev];
          return next.length > 25 ? next.slice(next.length - 25) : next;
        });
      }
      lastNavRef.current = curr;
    }
  }, [activeView, activeProductId, selectedCategory]);

  // Browser Back/Forward synchronization
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseInitialRoute(window.location.pathname, window.location.search);
      restoringNavRef.current = true;
      setNavHistory((stack) => (stack.length > 0 ? stack.slice(0, -1) : stack));
      setActiveView(parsed.view);
      setActiveProductId(parsed.productId);
      setSelectedCategory(parsed.category);
      setActiveTrackingCode(parsed.trackingCode);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const fallbackTarget: NavSnapshot =
    activeView === 'product'
      ? { view: 'catalog', productId: null, category: activeProduct?.category ?? 'Tümü' }
      : { view: 'store', productId: null, category: 'Tümü' };
  const previousNavSnapshot =
    navHistory.length > 0 ? navHistory[navHistory.length - 1] : fallbackTarget;

  function handleGoBack() {
    if (navHistory.length > 0) {
      const target = navHistory[navHistory.length - 1];
      restoringNavRef.current = true;
      setNavHistory((stack) => stack.slice(0, -1));
      setActiveView(target.view);
      setActiveProductId(target.productId);
      setSelectedCategory(target.category);
    } else {
      restoringNavRef.current = true;
      setActiveView(fallbackTarget.view);
      setActiveProductId(fallbackTarget.productId);
      setSelectedCategory(fallbackTarget.category);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Push semantic URL when active view, product, or catalog category changes
  useEffect(() => {
    if (activeView === 'product' && !activeProductId) return;
    const nextPath = buildViewPath(activeView, {
      productId: activeProduct?.id ?? activeProductId,
      category: selectedCategory,
      trackingCode: activeView === 'orders' ? activeTrackingCode : null,
    });
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (currentPath !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, [activeView, activeProduct, activeProductId, selectedCategory, activeTrackingCode]);

  // Dynamic <title>, meta description, canonical, OG/Twitter, robots & JSON-LD
  useEffect(() => {
    applySeoForView({
      view: activeView,
      activeProduct,
      selectedCategory,
      products,
    });
  }, [activeView, activeProduct, selectedCategory, products]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((curr) => (curr === message ? '' : curr));
    }, 3200);
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    try {
      const q = query(collection(db, 'products'), limit(500));
      const snap = await getDocs(q);
      if (snap.empty) {
        setProducts(SEED_PRODUCTS);
        setCatalogSynced(false);
      } else {
        const seedById = new Map(SEED_PRODUCTS.map((s) => [s.id, s]));
        const loaded: Product[] = snap.docs.map((d) => {
          const data = d.data();
          const rawCompare = Number(data.compareAtPrice);
          const compareAtPrice = Number.isFinite(rawCompare) && rawCompare > 0 ? rawCompare : undefined;
          const rawCost = Number(data.costPrice);
          const costPrice = Number.isFinite(rawCost) && rawCost >= 0 && data.costPrice !== undefined ? rawCost : undefined;
          const rawTax = Number(data.taxRate);
          const taxRate = Number.isFinite(rawTax) && rawTax >= 0 && data.taxRate !== undefined ? rawTax : undefined;
          const rawWeight = Number(data.weightGrams);
          const weightGrams =
            Number.isFinite(rawWeight) && rawWeight > 0 && data.weightGrams !== undefined
              ? rawWeight
              : undefined;
          const storedVariantOptions: ProductVariantOption[] | undefined = Array.isArray(data.variantOptions)
            ? data.variantOptions
                .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
                .map((v) => ({
                  label: String(v.label || ''),
                  price: Number(v.price) || 0,
                  stock: Number(v.stock) || 0,
                }))
                .filter((v) => v.label && v.price > 0)
            : undefined;
          const hasStoredVariantOptions = Boolean(
            storedVariantOptions && storedVariantOptions.length > 0,
          );
          const baseProduct: Product = {
            id: d.id,
            title: String(data.title || ''),
            category: (data.category as ProductCategory) || 'Hediyelik Eşya',
            sku: String(data.sku || ''),
            price: Number(data.price) || 0,
            compareAtPrice,
            costPrice,
            taxRate,
            barcode: data.barcode ? String(data.barcode) : undefined,
            weightGrams,
            seoTitle: data.seoTitle ? String(data.seoTitle) : undefined,
            seoDescription: data.seoDescription ? String(data.seoDescription) : undefined,
            stock: Number(data.stock) || 0,
            description: String(data.description || ''),
            material: String(data.material || ''),
            dimensions: String(data.dimensions || ''),
            imageUrl: String(data.imageUrl || ''),
            imageUrls: Array.isArray(data.imageUrls)
              ? data.imageUrls.map((u) => String(u)).filter(Boolean)
              : undefined,
            svgVariant: String(data.svgVariant || ''),
            badge: String(data.badge || ''),
            variants: Array.isArray(data.variants) ? data.variants : ['Standart'],
            variantOptions: hasStoredVariantOptions ? storedVariantOptions : undefined,
            variantOptionsHydrated: !hasStoredVariantOptions,
            isWomenCraft: typeof data.isWomenCraft === 'boolean' ? data.isWomenCraft : undefined,
            active: data.active !== false,
            featured: Boolean(data.featured),
            fromFirestore: true,
            createdAt: (() => {
              const raw = data.createdAt;
              if (!raw) return undefined;
              if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
              if (raw instanceof Date) return raw.getTime();
              if (typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
                return (raw as { toMillis: () => number }).toMillis();
              }
              if (typeof (raw as { toDate?: unknown }).toDate === 'function') {
                return (raw as { toDate: () => Date }).toDate().getTime();
              }
              if (typeof (raw as { seconds?: unknown }).seconds === 'number') {
                return (raw as { seconds: number }).seconds * 1000;
              }
              const parsed = Date.parse(String(raw));
              return Number.isFinite(parsed) ? parsed : undefined;
            })(),
            updatedAt: (() => {
              const raw = data.updatedAt;
              if (!raw) return undefined;
              if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
              if (raw instanceof Date) return raw.getTime();
              if (typeof (raw as { toMillis?: unknown }).toMillis === 'function') {
                return (raw as { toMillis: () => number }).toMillis();
              }
              if (typeof (raw as { toDate?: unknown }).toDate === 'function') {
                return (raw as { toDate: () => Date }).toDate().getTime();
              }
              if (typeof (raw as { seconds?: unknown }).seconds === 'number') {
                return (raw as { seconds: number }).seconds * 1000;
              }
              const parsed = Date.parse(String(raw));
              return Number.isFinite(parsed) ? parsed : undefined;
            })(),
          };
          if (hasStoredVariantOptions) {
            return baseProduct;
          }
          const resolvedOptions = hydrateProductVariantOptions(baseProduct, seedById.get(d.id));
          return {
            ...baseProduct,
            variantOptions: resolvedOptions,
            variants: resolvedOptions.map((o) => o.label),
          };
        });
        const loadedIds = new Set(loaded.map((p) => p.id));
        const missingSeeds = SEED_PRODUCTS.filter((seed) => !loadedIds.has(seed.id));
        setProducts([...loaded, ...missingSeeds]);
        setCatalogSynced(missingSeeds.length === 0);
      }
    } catch (err) {
      console.error('Catalog load fallback to Rize seed:', err);
      setProducts(SEED_PRODUCTS);
      setCatalogSynced(false);
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  const loadCategories = useCallback(async () => {
    try {
      const q = query(collection(db, 'categories'), orderBy('sortOrder', 'asc'), limit(100));
      const snap = await getDocs(q);
      if (snap.empty) {
        setCategories(DEFAULT_CATEGORIES);
        setCategoriesSynced(false);
      } else {
        const loaded: CategoryRecord[] = snap.docs
          .map((d) => {
            const data = d.data();
            const rawIcon = String(data.icon || 'tag');
            const icon: CategoryIconKey = VALID_CATEGORY_ICONS.includes(
              rawIcon as CategoryIconKey,
            )
              ? (rawIcon as CategoryIconKey)
              : 'tag';
            return {
              id: d.id,
              name: String(data.name || ''),
              subtitle: String(data.subtitle || ''),
              icon,
              sortOrder: Number.isFinite(Number(data.sortOrder)) ? Number(data.sortOrder) : 0,
              fromFirestore: true,
            };
          })
          .filter((c) => c.name.trim().length >= 2)
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'tr'));

        if (loaded.length > 0) {
          setCategories(loaded);
          setCategoriesSynced(true);
        } else {
          setCategories(DEFAULT_CATEGORIES);
          setCategoriesSynced(false);
        }
      }
    } catch (err) {
      console.error('Categories load fallback to defaults:', err);
      setCategories(DEFAULT_CATEGORIES);
      setCategoriesSynced(false);
    }
  }, []);

  const loadStoreSettings = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'storeSettings', 'storefront'));
      if (snap.exists()) {
        setStoreSettings(normalizeStoreSettings(snap.data()));
      } else {
        setStoreSettings(DEFAULT_STORE_SETTINGS);
      }
    } catch {
      setStoreSettings(DEFAULT_STORE_SETTINGS);
    }
  }, []);

  const loadProductStats = useCallback(async () => {
    const loaded = await fetchTopProductStats(30);
    setProductStatsMap(loaded);
  }, []);

  useEffect(() => {
    loadCatalog();
    loadCategories();
    loadStoreSettings();
    loadProductStats();
  }, [loadCatalog, loadCategories, loadStoreSettings, loadProductStats]);

  useEffect(() => installGlobalErrorListeners(), []);

  // Track real storefront product detail visits (global Firestore stats + personal browsing affinity)
  useEffect(() => {
    if (activeView !== 'product' || !activeProduct) return;
    if (skipNextProductAnalyticsRef.current) {
      skipNextProductAnalyticsRef.current = false;
      return;
    }

    // Record personal browsing affinity for "Sana Özel Önerilenler" (works for all products)
    const nowMs = Date.now();
    const prevVisit = lastAffinityVisitRef.current;
    if (!prevVisit || prevVisit.productId !== activeProduct.id || nowMs - prevVisit.at > 1500) {
      lastAffinityVisitRef.current = { productId: activeProduct.id, at: nowMs };
      setUserAffinity(recordUserProductVisit(activeProduct));
    }

    if (!activeProduct.fromFirestore) return;

    let cancelled = false;
    void recordProductView(activeProduct).then((recorded) => {
      if (!recorded || cancelled) return;
      const now = new Date();
      setProductStatsMap((prev) => {
        const existing = prev[activeProduct.id];
        return {
          ...prev,
          [activeProduct.id]: {
            productId: activeProduct.id,
            viewCount: (existing?.viewCount ?? 0) + 1,
            cartAddCount: existing?.cartAddCount ?? 0,
            lastViewedAt: now,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          },
        };
      });
    });

    return () => {
      cancelled = true;
    };
  }, [activeView, activeProduct]);

  // Track category browsing interest for personalized homepage recommendations
  useEffect(() => {
    if (activeView !== 'catalog' || !selectedCategory || selectedCategory === 'Tümü') return;
    setUserAffinity(recordUserCategoryVisit(selectedCategory));
  }, [activeView, selectedCategory]);

  useEffect(() => {
    if (!authReady) return;
    if (!user || !user.emailVerified) {
      setWishlistIds(new Set());
      setIsFirestoreAdmin(false);
      setFirestoreAdminRole('super_admin');
      setAdminCheckReady(true);
      if (!user) setUserProfile(null);
      return;
    }
    let cancelled = false;
    const uid = user.uid;
    const emailMatchesAdmin = user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();
    setAdminCheckReady(emailMatchesAdmin);

    async function loadMemberData() {
      try {
        const [wishSnap, profileSnap, adminSnap] = await Promise.all([
          getDocs(query(collection(db, `users/${uid}/wishlist`), limit(50))),
          getDoc(doc(db, 'users', uid)),
          emailMatchesAdmin
            ? Promise.resolve(null)
            : getDoc(doc(db, 'admins', uid)).catch(() => null),
        ]);
        if (cancelled) return;
        setWishlistIds(new Set(wishSnap.docs.map((d) => d.id)));
        const hasAdminDoc = Boolean(adminSnap && adminSnap.exists());
        setIsFirestoreAdmin(hasAdminDoc);
        if (hasAdminDoc && adminSnap) {
          const rawRole = adminSnap.data()?.role;
          setFirestoreAdminRole(VALID_ADMIN_ROLES.includes(rawRole) ? rawRole : 'super_admin');
        } else {
          setFirestoreAdminRole('super_admin');
        }
        if (profileSnap.exists()) {
          const data = profileSnap.data();
          setUserProfile({
            uid: String(data.uid),
            fullName: String(data.fullName || ''),
            phone: String(data.phone || ''),
            city: String(data.city || ''),
            address: String(data.address || ''),
            postalCode: String(data.postalCode || ''),
          });
        } else {
          setUserProfile(null);
        }
      } catch (err) {
        console.error('Member data fetch error:', err);
      } finally {
        if (!cancelled) setAdminCheckReady(true);
      }
    }
    loadMemberData();
    return () => {
      cancelled = true;
    };
  }, [authReady, user]);

  // Redirect non-admin users away from the admin view once auth & role check complete
  useEffect(() => {
    if (authReady && adminCheckReady && activeView === 'admin' && !isAdmin) {
      setActiveView('store');
    }
  }, [authReady, adminCheckReady, activeView, isAdmin]);

  async function handleOpenAuth() {
    setAuthModalOpen(true);
  }

  async function handleSignOut() {
    await signOut(auth);
    setUserProfile(null);
    setIsFirestoreAdmin(false);
    setFirestoreAdminRole('super_admin');
    if (activeView === 'admin') {
      setActiveView('store');
    }
    showToast('Oturum kapatıldı.');
  }

  function handleOpenProduct(product: Product) {
    setActiveProductId(product.id);
    setActiveView('product');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleSlideAction(slide: BannerSlide) {
    if (slide.actionType === 'product' && slide.targetId) {
      const found = products.find((p) => p.id === slide.targetId);
      if (found) {
        handleOpenProduct(found);
        return;
      }
    }
    if (slide.actionType === 'category' && slide.targetCategory) {
      setSelectedCategory(slide.targetCategory);
      setActiveView('catalog');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (slide.actionType === 'advisor') {
      setActiveView('advisor');
      return;
    }
    document.getElementById('collection-section')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleAddToCart(product: Product, variant: string, quantity = 1) {
    const resolvedOpt = getVariantOption(product, variant);
    const resolvedVariant = resolvedOpt.label;
    const resolvedPrice = resolvedOpt.price;
    const resolvedStock = resolvedOpt.stock;
    if (resolvedStock <= 0) {
      showToast(`${product.title} (${resolvedVariant}) şu an stokta yok.`);
      return;
    }

    setCart((prev) => {
      const existing = prev.find(
        (item) => item.productId === product.id && item.variant === resolvedVariant,
      );
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id && item.variant === resolvedVariant
            ? {
                ...item,
                unitPrice: resolvedPrice,
                maxStock: resolvedStock,
                quantity: Math.min(resolvedStock || 50, item.quantity + quantity),
              }
            : item,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          title: product.title,
          category: product.category,
          variant: resolvedVariant,
          quantity: Math.min(resolvedStock || 50, Math.max(1, quantity)),
          unitPrice: resolvedPrice,
          imageUrl: product.imageUrl,
          svgVariant: product.svgVariant,
          maxStock: resolvedStock,
          fromFirestore: product.fromFirestore,
        },
      ];
    });
    const showVariantSuffix =
      resolvedVariant && resolvedVariant !== 'Standart' && product.variants.length > 1;
    showToast(
      showVariantSuffix
        ? `${product.title} (${resolvedVariant}) sepete eklendi.`
        : `${product.title} sepete eklendi.`,
    );

    setUserAffinity(recordUserCartAffinity(product));

    if (product.fromFirestore) {
      void recordProductCartAdd(product).then((recorded) => {
        if (!recorded) return;
        const now = new Date();
        setProductStatsMap((prev) => {
          const existing = prev[product.id];
          return {
            ...prev,
            [product.id]: {
              productId: product.id,
              viewCount: existing?.viewCount ?? 0,
              cartAddCount: (existing?.cartAddCount ?? 0) + 1,
              lastViewedAt: existing?.lastViewedAt ?? now,
              createdAt: existing?.createdAt ?? now,
              updatedAt: now,
            },
          };
        });
      });
    }
  }

  function handleUpdateQuantity(productId: string, variant: string, delta: number) {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId || item.variant !== variant) return item;
          const next = item.quantity + delta;
          if (next <= 0) return null;
          return { ...item, quantity: Math.min(Math.max(1, item.maxStock || 50), next) };
        })
        .filter((item): item is CartItem => item !== null),
    );
  }

  function handleRemoveItem(productId: string, variant: string) {
    setCart((prev) =>
      prev.filter((item) => !(item.productId === productId && item.variant === variant)),
    );
  }

  function handleRemoveProductFromCart(product: Product) {
    setCart((prev) => prev.filter((item) => item.productId !== product.id));
    showToast(`${product.title} sepetten kaldırıldı.`);
  }

  async function handleToggleWishlist(productId: string) {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    if (!catalogSynced) {
      showToast('Favoriye eklemek için kataloğun veritabanına aktarılmış olması gerekir.');
      return;
    }
    const path = `users/${user.uid}/wishlist`;
    const isSaved = wishlistIds.has(productId);
    try {
      if (isSaved) {
        await deleteDoc(doc(db, path, productId));
        setWishlistIds((prev) => {
          const next = new Set(prev);
          next.delete(productId);
          return next;
        });
        showToast('Favorilerden çıkarıldı.');
      } else {
        await setDoc(doc(db, path, productId), {
          productId,
          userId: user.uid,
          createdAt: serverTimestamp(),
        });
        setWishlistIds((prev) => new Set(prev).add(productId));
        showToast('Favorilere eklendi.');
      }
    } catch (err) {
      handleFirestoreError(
        err,
        isSaved ? OperationType.DELETE : OperationType.CREATE,
        `${path}/${productId}`,
      );
    }
  }

  const displayedProducts = useMemo(() => {
    return products.filter((p) => p.active);
  }, [products]);

  const categoryCounts = useMemo(() => {
    const counts = { Tümü: 0 } as Record<'Tümü' | ProductCategory, number>;
    for (const cat of categories) {
      counts[cat.name] = 0;
    }
    for (const product of products) {
      if (!product.active) continue;
      counts['Tümü'] += 1;
      counts[product.category] = (counts[product.category] ?? 0) + 1;
    }
    return counts;
  }, [products, categories]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  const isRizesporCatalogSearch = useMemo(() => {
    if (activeView !== 'catalog' || selectedCategory !== 'Tümü') return false;
    const q = catalogSearchQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return false;
    const matches = products.filter((p) => {
      if (!p.active) return false;
      const haystack =
        `${p.title} ${p.description} ${p.category} ${p.material} ${p.badge}`.toLocaleLowerCase(
          'tr-TR',
        );
      return haystack.includes(q);
    });
    return matches.length > 0 && matches.every((p) => p.category === 'Rizespor');
  }, [activeView, selectedCategory, catalogSearchQuery, products]);

  const isRizesporTheme =
    (activeView === 'catalog' &&
      (selectedCategory === 'Rizespor' || isRizesporCatalogSearch)) ||
    (activeView === 'product' && activeProduct?.category === 'Rizespor');

  return (
    <div
      className={`min-h-screen flex flex-col text-[#0F172A] transition-colors duration-200 ${
        isRizesporTheme ? 'rizespor-page-theme' : 'bg-[#F8FAFC]'
      }`}
    >
      {activeView !== 'admin' &&
        storeSettings.announcementEnabled &&
        storeSettings.announcementText.trim() && (
          <div className="bg-[#0F172A] text-white text-center px-4 py-2 text-xs font-medium">
            {storeSettings.announcementText}
          </div>
        )}

      <Header
        activeView={activeView}
        isRizesporTheme={isRizesporTheme}
        categories={categories}
        selectedCategory={selectedCategory}
        categoryCounts={categoryCounts}
        products={displayedProducts}
        onSelectProduct={handleOpenProduct}
        onSelectCategory={(category) => {
          setCatalogSearchQuery('');
          setSelectedCategory(category);
          setActiveView('catalog');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onNavigate={(view) => {
          setActiveView(view);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        cartCount={cartCount}
        onOpenCart={() => {
          setActiveView('cart');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        searchQuery={catalogSearchQuery}
        onSearch={(query) => {
          setCatalogSearchQuery(query);
          setSelectedCategory('Tümü');
          setActiveView('catalog');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        isLoggedIn={Boolean(user)}
        onOpenAuth={handleOpenAuth}
      />

      <main className="flex-1 min-w-0 overflow-x-clip">
        <PageNavigationBar
          activeView={activeView}
          selectedCategory={selectedCategory}
          activeProduct={activeProduct}
          isRizesporTheme={isRizesporTheme}
          previousLabel={getNavLabel(previousNavSnapshot)}
          onBack={handleGoBack}
          onGoHome={() => {
            setActiveView('store');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenCatalog={(category) => {
            setSelectedCategory(category);
            setActiveView('catalog');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {activeView === 'store' && (
          <>
            {/* Section 1: Modern Direct-Sales Shoppable Hero Banner */}
            <section className="max-w-[1280px] mx-auto px-5 md:px-10 pt-5 md:pt-7 pb-0">
              <HeroBannerCarousel
                slides={storeSettings.heroSlides}
                products={displayedProducts}
                cart={cart}
                freeShippingThreshold={storeSettings.freeShippingThreshold}
                onSlideAction={handleSlideAction}
                onOpenProduct={handleOpenProduct}
                onAddToCart={handleAddToCart}
                onBuyNow={(product, variant, quantity = 1) => {
                  handleAddToCart(product, variant, quantity);
                  setActiveView('cart');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onOpenAdvisor={() => {
                  setActiveView('advisor');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </section>

            {/* Section 2: Hepsiburada-Style Smart Showcase & Collection Grid */}
            <section
              id="collection-section"
              className="max-w-[1280px] mx-auto px-5 md:px-10 pt-5 pb-8 md:pt-6 md:pb-12"
            >
              <StorefrontCollectionSection
                products={displayedProducts}
                categories={categories}
                catalogLoading={catalogLoading}
                cart={cart}
                wishlistIds={wishlistIds}
                productStatsMap={productStatsMap}
                userAffinity={userAffinity}
                onOpenProduct={handleOpenProduct}
                onToggleWishlist={handleToggleWishlist}
                onAddToCart={handleAddToCart}
                onRemoveFromCart={handleRemoveProductFromCart}
                onOpenCatalog={(category) => {
                  setSelectedCategory(category);
                  setActiveView('catalog');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              />
            </section>
          </>
        )}

        {activeView === 'catalog' && (
          <CatalogView
            products={products}
            categories={categories}
            cart={cart}
            selectedCategory={selectedCategory}
            onCategoryChange={(category) => {
              setSelectedCategory(category);
            }}
            wishlistIds={wishlistIds}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
            onRemoveFromCart={handleRemoveProductFromCart}
            onSelectProduct={handleOpenProduct}
            onBackToHome={() => {
              setActiveView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            searchQuery={catalogSearchQuery}
            onSearchQueryChange={setCatalogSearchQuery}
          />
        )}

        {activeView === 'product' && activeProduct && (
          <ProductDetailView
            product={activeProduct}
            allProducts={products}
            cart={cart}
            isWishlisted={wishlistIds.has(activeProduct.id)}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
            onUpdateCartQuantity={handleUpdateQuantity}
            onRemoveCartItem={(productId, variant) => {
              handleRemoveItem(productId, variant);
              showToast(`${activeProduct.title} (${variant}) sepetten kaldırıldı.`);
            }}
            onOpenCart={() => {
              setActiveView('cart');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onBuyNow={(product, variant, quantity) => {
              handleAddToCart(product, variant, quantity);
              setActiveView('cart');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectProduct={handleOpenProduct}
            onSelectCategory={(category) => {
              setSelectedCategory(category);
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onBackToStore={() => {
              setActiveView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={showToast}
            currentUserId={user?.uid}
            currentUserName={userProfile?.fullName || user?.displayName || ''}
            currentUserEmailVerified={Boolean(user?.emailVerified)}
            freeShippingThreshold={storeSettings.freeShippingThreshold}
          />
        )}

        {activeView === 'advisor' && (
          <AdvisorView
            products={products}
            user={user}
            onAddToCart={handleAddToCart}
            onSelectProduct={handleOpenProduct}
            onSignIn={handleOpenAuth}
          />
        )}

        {activeView === 'orders' && (
          <OrdersView
            user={user}
            isAdmin={isAdmin}
            onSignIn={handleOpenAuth}
            refreshKey={ordersRefreshKey}
            initialTrackingCode={activeTrackingCode}
            onTrackingCodeChange={(code) => setActiveTrackingCode(code)}
          />
        )}

        {activeView === 'admin' && isAdmin && (
          <AdminView
            user={user}
            isAdmin={isAdmin}
            adminRole={adminRole}
            products={products}
            categories={categories}
            catalogSynced={catalogSynced}
            categoriesSynced={categoriesSynced}
            storeSettings={storeSettings}
            onStoreSettingsChanged={setStoreSettings}
            onOpenStore={() => {
              setActiveView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSignOut={() => {
              void handleSignOut();
            }}
            onPreviewProduct={(product) => {
              skipNextProductAnalyticsRef.current = true;
              handleOpenProduct(product);
            }}
            onSignIn={handleOpenAuth}
            onCatalogChanged={loadCatalog}
            onCategoriesChanged={loadCategories}
            onProductStatsChanged={loadProductStats}
          />
        )}

        {activeView === 'account' && (
          <AccountView
            user={user}
            isAdmin={isAdmin}
            profile={userProfile}
            wishlistCount={wishlistIds.size}
            onProfileSaved={setUserProfile}
            onSignOut={handleSignOut}
            onNavigate={(view) => {
              setActiveView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectCategory={(category) => {
              setSelectedCategory(category);
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={showToast}
          />
        )}

        {activeView === 'about' && (
          <AboutView
            products={displayedProducts}
            categories={categories}
            storeSettings={storeSettings}
            onExplore={() => {
              setCatalogSearchQuery('');
              setSelectedCategory('Tümü');
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectCategory={(category) => {
              setCatalogSearchQuery('');
              setSelectedCategory(category);
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAdvisor={() => {
              setActiveView('advisor');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenWomenProject={() => {
              setActiveView('women-project');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onTrackOrder={() => {
              setActiveView('orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeView === 'women-project' && (
          <WomenEntrepreneursView
            products={products}
            cart={cart}
            wishlistIds={wishlistIds}
            onSelectProduct={handleOpenProduct}
            onAddToCart={handleAddToCart}
            onToggleWishlist={handleToggleWishlist}
            onOpenCatalog={(category) => {
              setSelectedCategory(category);
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={showToast}
          />
        )}

        {activeView === 'cart' && (
          <CartView
            items={cart}
            user={user}
            userProfile={userProfile}
            catalogSynced={catalogSynced}
            freeShippingThreshold={storeSettings.freeShippingThreshold}
            standardShippingFee={storeSettings.standardShippingFee}
            onNavigate={(view) => {
              setActiveView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveItem}
            onClearCart={() => setCart([])}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOrderComplete={(_orderNumber, trackingCode) => {
              setOrdersRefreshKey((k) => k + 1);
              showToast(`Siparişiniz kaydedildi · Takip Kodu: ${trackingCode}`);
            }}
            onTrackOrder={(trackingCode) => {
              setActiveTrackingCode(trackingCode);
              setActiveView('orders');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
      </main>

      <Footer
        activeView={activeView}
        categories={categories}
        selectedCategory={selectedCategory}
        user={user}
        isAdmin={isAdmin}
        onNavigate={(view) => setActiveView(view)}
        onSelectCategory={(category) => {
          setCatalogSearchQuery('');
          setSelectedCategory(category);
          setActiveView('catalog');
        }}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      {/* Modals & Drawers */}

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(msg) => showToast(msg)}
      />

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 rounded-md text-[#FFFFFF] px-4 py-3 text-xs font-medium border ${
            isRizesporTheme
              ? 'bg-gradient-to-r from-[#005B31] to-[#003E80] border-[#86EFAC]/40 shadow-[0_8px_24px_-6px_rgba(0,75,155,0.45)]'
              : 'bg-[#0F172A] border-[#1E293B]'
          }`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
