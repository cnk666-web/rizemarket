import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  Heart,
  Loader2,
  LogOut,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { ActiveView, CartItem, Product, ProductCategory, UserProfile } from './types';
import { ADMIN_EMAIL, CATEGORIES, SEED_PRODUCTS } from './data/seedCatalog';
import {
  auth,
  db,
  formatTRY,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import { Header } from './components/Header';
import { HeroBannerCarousel, type BannerSlide } from './components/HeroBannerCarousel';
import { ProductVisual } from './components/ProductVisual';
import { ProductDetailView } from './components/ProductDetailView';
import { CatalogView } from './components/CatalogView';
import { CartView } from './components/CartView';
import { AuthModal } from './components/AuthModal';
import { AccountView } from './components/AccountView';
import { AdvisorView } from './components/AdvisorView';
import { OrdersView } from './components/OrdersView';
import { AdminView } from './components/AdminView';
import { AboutView } from './components/AboutView';
import { PageNavigationBar } from './components/PageNavigationBar';
import { applySeoForView, buildViewPath, parseInitialRoute } from './lib/seo';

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
    default:
      return 'Ana Sayfa';
  }
}

const CART_STORAGE_KEY = 'kackar_sepeti_cart_v1';

export default function App() {
  const [initialRoute] = useState(() =>
    typeof window !== 'undefined'
      ? parseInitialRoute(window.location.pathname, window.location.search)
      : { view: 'store' as ActiveView, productId: null, category: 'Tümü' as 'Tümü' | ProductCategory },
  );

  const [activeView, setActiveView] = useState<ActiveView>(initialRoute.view);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [products, setProducts] = useState<Product[]>(SEED_PRODUCTS);
  const [catalogSynced, setCatalogSynced] = useState(false);
  const [catalogLoading, setCatalogLoading] = useState(true);

  const [selectedCategory, setSelectedCategory] = useState<'Tümü' | ProductCategory>(
    initialRoute.category,
  );
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc'>('featured');
  const [searchInput, setSearchInput] = useState('');
  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);
  const [aiSearchNote, setAiSearchNote] = useState('');
  const [aiSearching, setAiSearching] = useState(false);
  const [aiSearchError, setAiSearchError] = useState('');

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

  const isAdmin = Boolean(
    user && user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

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
    });
    const currentPath = `${window.location.pathname}${window.location.search}`;
    if (currentPath !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, [activeView, activeProduct, activeProductId, selectedCategory]);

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
      const q = query(collection(db, 'products'), limit(50));
      const snap = await getDocs(q);
      if (snap.empty) {
        setProducts(SEED_PRODUCTS);
        setCatalogSynced(false);
      } else {
        const loaded: Product[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            title: String(data.title || ''),
            category: (data.category as ProductCategory) || 'Hediyelik Eşya',
            sku: String(data.sku || ''),
            price: Number(data.price) || 0,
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
            active: data.active !== false,
            featured: Boolean(data.featured),
            fromFirestore: true,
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

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setWishlistIds(new Set());
      if (!user) setUserProfile(null);
      return;
    }
    const uid = user.uid;
    async function loadMemberData() {
      try {
        const [wishSnap, profileSnap] = await Promise.all([
          getDocs(query(collection(db, `users/${uid}/wishlist`), limit(50))),
          getDoc(doc(db, 'users', uid)),
        ]);
        setWishlistIds(new Set(wishSnap.docs.map((d) => d.id)));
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
      }
    }
    loadMemberData();
  }, [authReady, user]);

  async function handleOpenAuth() {
    setAuthModalOpen(true);
  }

  async function handleSignOut() {
    await signOut(auth);
    setUserProfile(null);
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
      clearSearch();
    }
    if (slide.actionType === 'advisor') {
      setActiveView('advisor');
      return;
    }
    document.getElementById('collection-section')?.scrollIntoView({ behavior: 'smooth' });
  }

  function handleAddToCart(product: Product, variant: string, quantity = 1) {
    setCart((prev) => {
      const existing = prev.find(
        (item) => item.productId === product.id && item.variant === variant,
      );
      if (existing) {
        return prev.map((item) =>
          item.productId === product.id && item.variant === variant
            ? { ...item, quantity: Math.min(product.stock || 50, item.quantity + quantity) }
            : item,
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          title: product.title,
          category: product.category,
          variant,
          quantity,
          unitPrice: product.price,
          imageUrl: product.imageUrl,
          svgVariant: product.svgVariant,
          maxStock: product.stock,
          fromFirestore: product.fromFirestore,
        },
      ];
    });
    showToast(`${product.title} sepete eklendi.`);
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

  async function handleSmartSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      setAiMatchedIds(null);
      setAiSearchNote('');
      setAiSearchError('');
      return;
    }
    setAiSearching(true);
    setAiSearchError('');
    try {
      const response = await fetch('/api/ai/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          catalog: products.map((p) => ({
            id: p.id,
            title: p.title,
            category: p.category,
            price: p.price,
            stock: p.stock,
            description: p.description,
            material: p.material,
            dimensions: p.dimensions,
          })),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Akıllı arama başarısız oldu.');
      }
      setAiMatchedIds(Array.isArray(data.matchedProductIds) ? data.matchedProductIds : []);
      setAiSearchNote(String(data.explanation || ''));
      setSelectedCategory('Tümü');
      const el = document.getElementById('collection-section');
      el?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
      setAiSearchError(err instanceof Error ? err.message : 'Arama hatası oluştu.');
    } finally {
      setAiSearching(false);
    }
  }

  function clearSearch() {
    setSearchInput('');
    setAiMatchedIds(null);
    setAiSearchNote('');
    setAiSearchError('');
  }

  const displayedProducts = useMemo(() => {
    let list = products.filter((p) => p.active);

    if (aiMatchedIds !== null) {
      const orderMap = new Map(aiMatchedIds.map((id, idx) => [id, idx]));
      list = list.filter((p) => orderMap.has(p.id));
      list.sort((a, b) => (orderMap.get(a.id) ?? 99) - (orderMap.get(b.id) ?? 99));
      return list;
    }

    if (selectedCategory !== 'Tümü') {
      list = list.filter((p) => p.category === selectedCategory);
    }

    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => a.price - b.price);
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => b.price - a.price);
    }
    return list;
  }, [products, selectedCategory, sortBy, aiMatchedIds]);

  const categoryCounts = useMemo(() => {
    const counts: Record<'Tümü' | ProductCategory, number> = {
      'Tümü': 0,
      'Bal & Kahvaltılık': 0,
      'Peynir & Tereyağı': 0,
      'Rize Çayı': 0,
      'Hediyelik Eşya': 0,
    };
    for (const product of products) {
      if (!product.active) continue;
      counts['Tümü'] += 1;
      counts[product.category] = (counts[product.category] ?? 0) + 1;
    }
    return counts;
  }, [products]);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Header
        activeView={activeView}
        selectedCategory={selectedCategory}
        categoryCounts={categoryCounts}
        onSelectCategory={(category) => {
          setSelectedCategory(category);
          clearSearch();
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
      />

      <main className="flex-1">
        <PageNavigationBar
          activeView={activeView}
          selectedCategory={selectedCategory}
          activeProduct={activeProduct}
          previousLabel={getNavLabel(previousNavSnapshot)}
          onBack={handleGoBack}
          onGoHome={() => {
            setActiveView('store');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onOpenCatalog={(category) => {
            setSelectedCategory(category);
            clearSearch();
            setActiveView('catalog');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />

        {activeView === 'store' && (
          <>
            {/* Section 1: 1-2-3-4-5 Sliding Hero Banner + Smart Search Bar */}
            <section className="max-w-[1280px] mx-auto px-5 md:px-10 pt-5 md:pt-7 pb-0 space-y-4">
              <HeroBannerCarousel onSlideAction={handleSlideAction} />

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
                <form onSubmit={handleSmartSearch} className="flex-1 max-w-2xl">
                  <label htmlFor="ai-search-input" className="sr-only">
                    Akıllı yöresel ürün arama
                  </label>
                  <div className="flex rounded-xl overflow-hidden border border-[#CBD5E1] bg-[#FFFFFF] shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus-within:border-[#1D4ED8] focus-within:ring-2 focus-within:ring-[#1D4ED8]/15 transition-all">
                    <div className="flex items-center pl-3.5 text-[#64748B]">
                      <Search className="w-4 h-4" />
                    </div>
                    <input
                      id="ai-search-input"
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="Örn: Mıhlama için peynir ve tereyağı veya 2.000 TL altı hediye..."
                      className="flex-1 min-w-0 px-3 py-3 text-sm bg-transparent text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
                    />
                    {searchInput && (
                      <button
                        type="button"
                        onClick={clearSearch}
                        aria-label="Aramayı temizle"
                        className="px-2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={aiSearching}
                      className="px-4 py-2 m-1 rounded-lg text-xs font-semibold bg-[#0F172A] text-white hover:bg-[#1E293B] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
                    >
                      {aiSearching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Akıllı Ara
                    </button>
                  </div>
                  {aiSearchError && (
                    <p className="text-xs text-[#8C2F2F] mt-2">{aiSearchError}</p>
                  )}
                </form>

                <button
                  type="button"
                  onClick={() => setActiveView('advisor')}
                  className="btn-secondary px-4 py-2.5 text-xs sm:text-sm whitespace-nowrap w-fit"
                >
                  Hediye Sepeti Önerisi Al
                </button>
              </div>
            </section>

            {/* Section 2: Featured Regional Products Grid */}
            <section
              id="collection-section"
              className="max-w-[1280px] mx-auto px-5 md:px-10 pt-4 pb-8 md:pt-5 md:pb-12"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4 mb-6 md:mb-8">
                {/* Desktop horizontal category tablist */}
                <div
                  role="tablist"
                  aria-label="Ürün kategorileri"
                  className="hidden md:flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] w-fit"
                >
                  {CATEGORIES.map((category) => {
                    const active = selectedCategory === category && aiMatchedIds === null;
                    return (
                      <button
                        key={category}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setSelectedCategory(category);
                          if (aiMatchedIds !== null) clearSearch();
                        }}
                        className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-[#FFFFFF] text-[#0F172A] border border-[#E2E8F0]'
                            : 'text-[#475569] hover:text-[#0F172A] border border-transparent'
                        }`}
                      >
                        {category}
                      </button>
                    );
                  })}
                </div>

                {/* Mobile dropdown + sort row */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between md:justify-end gap-2.5 sm:gap-4 text-xs text-[#475569] w-full md:w-auto">
                  <div className="grid grid-cols-2 md:flex items-center gap-2.5 md:gap-4 w-full md:w-auto">
                    <select
                      aria-label="Ürün kategorisi"
                      value={selectedCategory}
                      onChange={(e) => {
                        setSelectedCategory(e.target.value as typeof selectedCategory);
                        if (aiMatchedIds !== null) clearSearch();
                      }}
                      className="md:hidden w-full min-w-0 px-3 py-2.5 rounded-md bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] text-xs font-medium cursor-pointer focus:outline-none focus:border-[#1D4ED8]"
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </select>

                    <span className="hidden md:inline tabular-nums whitespace-nowrap">
                      {displayedProducts.length} ürün
                    </span>

                    <select
                      aria-label="Sıralama"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      className="w-full md:w-auto min-w-0 px-3 py-2.5 md:py-2 rounded-md bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] text-xs cursor-pointer focus:outline-none focus:border-[#1D4ED8]"
                    >
                      <option value="featured">Öne Çıkanlar</option>
                      <option value="price-asc">Fiyat: Artan</option>
                      <option value="price-desc">Fiyat: Azalan</option>
                    </select>
                  </div>

                  <span className="md:hidden tabular-nums text-[11px] text-[#64748B]">
                    {displayedProducts.length} ürün listeleniyor
                  </span>
                </div>
              </div>

              {aiMatchedIds !== null && (
                <div className="mb-8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] px-5 py-4">
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-[#1D4ED8]">
                      Akıllı Arama Sonucu · “{searchInput}”
                    </p>
                    <p className="text-xs text-[#475569]">
                      {aiSearchNote || `${displayedProducts.length} eşleşen yöresel ürün bulundu.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="text-xs font-medium text-[#0F172A] underline underline-offset-4 hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Tüm Ürünleri Göster
                  </button>
                </div>
              )}

              {catalogLoading ? (
                <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#475569]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Yöresel ürünler yükleniyor...
                </div>
              ) : displayedProducts.length === 0 ? (
                <div className="py-16 text-center rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] space-y-3">
                  <p className="font-display text-xl text-[#0F172A]">Eşleşen ürün bulunamadı</p>
                  <p className="text-sm text-[#475569]">
                    Farklı bir kategori seçin veya arama ifadenizi genişletin.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCategory('Tümü');
                      clearSearch();
                    }}
                    className="btn-secondary px-5 py-2.5 text-xs"
                  >
                    Filtreleri Temizle
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-4">
                  {displayedProducts.map((product) => {
                    const wishlisted = wishlistIds.has(product.id);
                    return (
                      <article
                        key={product.id}
                        className="group bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-2.5 sm:p-3 flex flex-col justify-between transition-all duration-200 hover:border-[#CBD5E1] hover:-translate-y-0.5 min-w-0"
                      >
                        <div className="min-w-0">
                          <div className="relative mb-2.5 rounded-md overflow-hidden">
                            <button
                              type="button"
                              onClick={() => handleOpenProduct(product)}
                              className="w-full block text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
                            >
                              <ProductVisual
                                imageUrl={product.imageUrl}
                                svgVariant={product.svgVariant}
                                title={product.title}
                                category={product.category}
                                className="aspect-square w-full"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleWishlist(product.id)}
                              aria-label={wishlisted ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                              className={`absolute top-2 right-2 w-8 h-8 rounded-full bg-[#FFFFFF]/92 backdrop-blur-sm border border-[#E2E8F0] shadow-xs flex items-center justify-center transition-all cursor-pointer active:scale-90 ${
                                wishlisted ? 'text-[#1D4ED8]' : 'text-[#475569] hover:text-[#0F172A]'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${wishlisted ? 'fill-current' : ''}`} />
                            </button>
                          </div>

                          <div className="text-[11px] text-[#475569] mb-1 truncate">
                            <span>{product.category}</span>
                            {product.badge && (
                              <>
                                <span aria-hidden="true"> · </span>
                                <span className="text-[#1D4ED8] font-medium">{product.badge}</span>
                              </>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenProduct(product)}
                            className="text-left cursor-pointer block w-full"
                          >
                            <h2 className="font-display text-sm font-medium text-[#0F172A] leading-snug line-clamp-2 min-h-[2.45rem] group-hover:text-[#1D4ED8] transition-colors">
                              {product.title}
                            </h2>
                          </button>
                        </div>

                        <div className="flex flex-col gap-2 pt-2.5 mt-2.5 border-t border-[#E2E8F0]">
                          <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                            {formatTRY(product.price)}
                          </span>
                          <button
                            type="button"
                            disabled={product.stock <= 0}
                            onClick={() =>
                              handleAddToCart(product, product.variants[0] || 'Standart', 1)
                            }
                            className="btn-outline-accent w-full py-2.5 px-2.5 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                          >
                            {product.stock > 0 && <ShoppingBag className="w-3.5 h-3.5 shrink-0" />}
                            <span>{product.stock <= 0 ? 'Tükendi' : 'Sepete Ekle'}</span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 3: Karadeniz Heritage & Cold-Chain Assurance */}
            <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-14 md:py-20 border-t border-[#E2E8F0]">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <h2 className="font-display text-3xl md:text-4xl font-medium text-[#0F172A] leading-tight">
                    Rize sofrasını eksiksiz kuran yöresel güvence.
                  </h2>
                </div>
                <div className="lg:col-span-7 space-y-6">
                  <p className="text-base text-[#475569] leading-relaxed max-w-2xl">
                    Katkısız yayla balını, haftalık taze yayık tereyağını ve uzayan kolot peynirini
                    doğru sıcaklığı koruyan ambalajlarla Türkiye’nin dört bir yanına gönderiyoruz.
                    Hediyelik Rize bezi ve bakır sahanlar özenli hediye kutusunda ulaşır.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-[#E2E8F0] text-sm">
                    <div>
                      <p className="font-display text-lg font-semibold tabular-nums text-[#0F172A]">
                        ₺1.500+
                      </p>
                      <p className="text-xs text-[#475569] mt-1">Tüm siparişlerde ücretsiz kargo</p>
                    </div>
                    <div>
                      <p className="font-display text-lg font-semibold text-[#0F172A]">
                        Soğuk Zincir
                      </p>
                      <p className="text-xs text-[#475569] mt-1">
                        Peynir ve tereyağında buz akülü paketleme
                      </p>
                    </div>
                    <div>
                      <p className="font-display text-lg font-semibold text-[#0F172A]">
                        %100 Doğal
                      </p>
                      <p className="text-xs text-[#475569] mt-1">
                        Rize yaylalarından katkısız üretim
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {activeView === 'catalog' && (
          <CatalogView
            products={products}
            selectedCategory={selectedCategory}
            onCategoryChange={(category) => {
              setSelectedCategory(category);
              clearSearch();
            }}
            wishlistIds={wishlistIds}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
            onSelectProduct={handleOpenProduct}
            onBackToHome={() => {
              setActiveView('store');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {activeView === 'product' && activeProduct && (
          <ProductDetailView
            product={activeProduct}
            allProducts={products}
            isWishlisted={wishlistIds.has(activeProduct.id)}
            onToggleWishlist={handleToggleWishlist}
            onAddToCart={handleAddToCart}
            onBuyNow={(product, variant, quantity) => {
              handleAddToCart(product, variant, quantity);
              setActiveView('cart');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectProduct={handleOpenProduct}
            onSelectCategory={(category) => {
              setSelectedCategory(category);
              clearSearch();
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
          />
        )}

        {activeView === 'admin' && (
          <AdminView
            user={user}
            isAdmin={isAdmin}
            products={products}
            catalogSynced={catalogSynced}
            onSignIn={handleOpenAuth}
            onCatalogChanged={loadCatalog}
          />
        )}

        {activeView === 'account' && (
          <AccountView
            user={user}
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
              clearSearch();
              setActiveView('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNotify={showToast}
          />
        )}

        {activeView === 'about' && (
          <AboutView
            onExplore={() => setActiveView('store')}
            onOpenAdvisor={() => setActiveView('advisor')}
          />
        )}

        {activeView === 'cart' && (
          <CartView
            items={cart}
            user={user}
            userProfile={userProfile}
            catalogSynced={catalogSynced}
            onNavigate={(view) => {
              setActiveView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onUpdateQuantity={handleUpdateQuantity}
            onRemoveItem={handleRemoveItem}
            onClearCart={() => setCart([])}
            onOpenAuth={() => setAuthModalOpen(true)}
            onOrderComplete={() => {
              setOrdersRefreshKey((k) => k + 1);
              showToast('Siparişiniz kaydedildi.');
            }}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-[#E2E8F0] bg-[#FFFFFF] mt-8">
        <div className="max-w-[1280px] mx-auto px-5 md:px-10 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#475569]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-display text-sm font-semibold text-[#0F172A]">
              rizemarket.net
            </span>
            <span aria-hidden="true">·</span>
            <span>© 2026</span>
            <span aria-hidden="true">·</span>
            <span>Merkez, Rize</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setActiveView('about');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#0F172A] underline underline-offset-4 cursor-pointer"
            >
              Hikâyemiz
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveView('account')}
                  className="truncate max-w-[200px] hover:text-[#0F172A] cursor-pointer"
                >
                  {user.email || user.displayName}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 text-[#0F172A] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Çıkış Yap
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="text-[#0F172A] underline underline-offset-4 hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap"
              >
                Giriş Yap / Üye Ol
              </button>
            )}
          </div>
        </div>
      </footer>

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
          className="fixed bottom-5 right-5 z-50 rounded-md bg-[#0F172A] text-[#FFFFFF] px-4 py-3 text-xs font-medium border border-[#1E293B]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
