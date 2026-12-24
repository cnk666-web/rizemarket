import { useState } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ImagePlus, Loader2, Plus, Star, Trash2, Wand2, X } from 'lucide-react';
import type { Product, ProductCategory, StoreInsight } from '../types';
import { SEED_PRODUCTS } from '../data/seedCatalog';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizeSku, sanitizeSlugId, VALID_CATEGORIES, validateProductForm } from '../lib/validation';

interface AdminViewProps {
  user: User | null;
  isAdmin: boolean;
  products: Product[];
  catalogSynced: boolean;
  onSignIn: () => Promise<void>;
  onCatalogChanged: () => Promise<void>;
}

const MIN_IMAGE_SLOTS = 5;
const MAX_IMAGE_SLOTS = 8;

function normalizeImageSlots(primary: string, extras?: string[]): string[] {
  const list: string[] = [];
  if (primary?.trim()) list.push(primary.trim());
  if (Array.isArray(extras)) {
    for (const url of extras) {
      const clean = String(url || '').trim();
      if (clean && !list.includes(clean)) {
        list.push(clean);
      }
    }
  }
  while (list.length < MIN_IMAGE_SLOTS) list.push('');
  return list.slice(0, MAX_IMAGE_SLOTS);
}

const EMPTY_FORM = {
  title: '',
  category: 'Bal & Kahvaltılık' as ProductCategory,
  sku: '',
  price: 450,
  stock: 15,
  description: '',
  material: '',
  dimensions: '',
  badge: '',
  variantsText: '500 g',
  imageUrl: '',
  imageUrls: ['', '', '', '', ''],
  svgVariant: '',
};

export function AdminView({
  user,
  isAdmin,
  products,
  catalogSynced,
  onSignIn,
  onCatalogChanged,
}: AdminViewProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [aiIdea, setAiIdea] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [insightsHeadline, setInsightsHeadline] = useState('');
  const [insights, setInsights] = useState<StoreInsight[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(false);

  if (!user) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-16">
        <div className="max-w-md bg-[#FFFFFF] border border-[#E2E8F0] p-8 space-y-4">
          <h1 className="font-display text-3xl font-medium text-[#0F172A]">Mağaza Yönetimi</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Ürün ekleme, stok güncelleme ve yapay zeka destekli katalog analizi için yetkili Google hesabınızla giriş yapın.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            Google ile Giriş Yap
          </button>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-16">
        <div className="max-w-lg bg-[#FFFFFF] border border-[#E2E8F0] p-8 space-y-3">
          <h1 className="font-display text-2xl font-medium text-[#0F172A]">Yetkisiz Erişim</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Bu panel yalnızca mağaza yöneticisi hesabına açıktır. Şu an{' '}
            <span className="font-mono text-[#0F172A]">{user.email}</span> ile oturum açtınız.
          </p>
        </div>
      </section>
    );
  }

  const totalInventoryValue = products.reduce((sum, p) => sum + p.price * p.stock, 0);
  const lowStockCount = products.filter((p) => p.stock <= 10).length;

  async function handleSeedCatalog() {
    setSeeding(true);
    setErrorMsg('');
    setFeedback('');
    try {
      const existingIds = new Set(products.filter((p) => p.fromFirestore).map((p) => p.id));
      const toSeed = SEED_PRODUCTS.filter((item) => !existingIds.has(item.id));
      if (toSeed.length === 0) {
        setFeedback('Tüm Rize kataloğu zaten veritabanında güncel.');
        setSeeding(false);
        return;
      }

      const batch = writeBatch(db);
      toSeed.forEach((item) => {
        const ref = doc(db, 'products', item.id);
        batch.set(ref, {
          title: item.title,
          category: item.category,
          sku: item.sku,
          price: Math.round(item.price),
          stock: Math.round(item.stock),
          description: item.description,
          material: item.material,
          dimensions: item.dimensions,
          imageUrl: item.imageUrl,
          svgVariant: item.svgVariant,
          badge: item.badge,
          variants: item.variants,
          active: item.active,
          featured: item.featured,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      await onCatalogChanged();
      setFeedback(`${toSeed.length} yeni yöresel Rize ürünü veritabanına aktarıldı.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSeeding(false);
    }
  }

  async function handleGenerateWithAi() {
    if (!aiIdea.trim()) return;
    setAiGenerating(true);
    setErrorMsg('');
    try {
      const response = await fetch('/api/ai/generate-listing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idea: aiIdea.trim(), targetCategory: form.category }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Ürün metni oluşturulamadı.');
      }
      setForm({
        title: String(data.title || '').slice(0, 120),
        category: VALID_CATEGORIES.includes(data.category) ? data.category : form.category,
        sku: sanitizeSku(String(data.sku || '')),
        price: Math.max(1, Math.round(Number(data.price) || 450)),
        stock: form.stock || 15,
        description: String(data.description || '').slice(0, 1500),
        material: String(data.material || '').slice(0, 200),
        dimensions: String(data.dimensions || '').slice(0, 120),
        badge: String(data.badge || '').slice(0, 40),
        variantsText: Array.isArray(data.variants) ? data.variants.join(', ') : '500 g',
        imageUrl: form.imageUrl,
        imageUrls: form.imageUrls,
        svgVariant: '',
      });
      setFeedback('Ürün bilgileri yapay zeka ile dolduruldu. Kontrol edip kaydedebilirsiniz.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Oluşturma hatası.');
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');

    const sanitizedPrice = Math.round(Number(form.price));
    const sanitizedStock = Math.round(Number(form.stock));
    const cleanedSku = sanitizeSku(form.sku || form.title.slice(0, 8));

    const validationError = validateProductForm({
      title: form.title,
      category: form.category,
      sku: cleanedSku,
      price: sanitizedPrice,
      stock: sanitizedStock,
      description: form.description,
      material: form.material,
      dimensions: form.dimensions,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const variants = form.variantsText
      .split(',')
      .map((v) => v.trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);

    const cleanedImages = form.imageUrls
      .map((u) => u.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, MAX_IMAGE_SLOTS);
    const primaryImage = cleanedImages[0] || form.imageUrl.trim().slice(0, 300);

    const productId = editingId || sanitizeSlugId(form.title, 'kackar-urun');
    setSaving(true);
    try {
      const ref = doc(db, 'products', productId);
      if (editingId) {
        await updateDoc(ref, {
          title: form.title.trim().slice(0, 120),
          category: form.category,
          sku: cleanedSku,
          price: sanitizedPrice,
          stock: sanitizedStock,
          description: form.description.trim().slice(0, 1500),
          material: form.material.trim().slice(0, 200),
          dimensions: form.dimensions.trim().slice(0, 120),
          imageUrl: primaryImage,
          imageUrls: cleanedImages,
          svgVariant: form.svgVariant.trim().slice(0, 40),
          badge: form.badge.trim().slice(0, 40),
          variants: variants.length > 0 ? variants : ['Standart'],
          active: true,
          featured: true,
          updatedAt: serverTimestamp(),
        });
        setFeedback('Ürün güncellendi.');
      } else {
        await setDoc(ref, {
          title: form.title.trim().slice(0, 120),
          category: form.category,
          sku: cleanedSku,
          price: sanitizedPrice,
          stock: sanitizedStock,
          description: form.description.trim().slice(0, 1500),
          material: form.material.trim().slice(0, 200),
          dimensions: form.dimensions.trim().slice(0, 120),
          imageUrl: primaryImage,
          imageUrls: cleanedImages,
          svgVariant: form.svgVariant.trim().slice(0, 40),
          badge: form.badge.trim().slice(0, 40),
          variants: variants.length > 0 ? variants : ['Standart'],
          active: true,
          featured: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback('Yeni ürün kataloğa eklendi.');
      }
      setForm(EMPTY_FORM);
      setEditingId(null);
      setAiIdea('');
      await onCatalogChanged();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `products/${productId}`);
    } finally {
      setSaving(false);
    }
  }

  function startEdit(product: Product) {
    setEditingId(product.id);
    setForm({
      title: product.title,
      category: product.category,
      sku: product.sku,
      price: product.price,
      stock: product.stock,
      description: product.description,
      material: product.material,
      dimensions: product.dimensions,
      badge: product.badge,
      variantsText: product.variants.join(', '),
      imageUrl: product.imageUrl,
      imageUrls: normalizeImageSlots(product.imageUrl, product.imageUrls),
      svgVariant: product.svgVariant,
    });
    setFeedback('');
    setErrorMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleDeleteProduct(productId: string) {
    try {
      await deleteDoc(doc(db, 'products', productId));
      await onCatalogChanged();
      setFeedback('Ürün silindi.');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
    }
  }

  async function handleRunInsights() {
    setInsightsLoading(true);
    setErrorMsg('');
    try {
      const ordersCountSnap = await getCountFromServer(collection(db, 'orders'));
      const ordersSnap = await getDocs(query(collection(db, 'orders'), limit(50)));
      const totalRevenue = ordersSnap.docs.reduce((s, d) => s + (Number(d.data().total) || 0), 0);
      const count = ordersCountSnap.data().count || ordersSnap.size;

      const response = await fetch('/api/ai/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ordersCount: count,
          totalRevenue,
          catalog: products.slice(0, 30).map((p) => ({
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
        throw new Error(data.error || 'Analiz oluşturulamadı.');
      }
      setInsightsHeadline(String(data.headline || ''));
      setInsights(Array.isArray(data.insights) ? data.insights : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Analiz sırasında hata oluştu.');
    } finally {
      setInsightsLoading(false);
    }
  }

  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-10 md:py-14 space-y-12">
      {/* Header & Seed */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-medium text-[#0F172A]">
            Mağaza Yönetimi
          </h1>
          <p className="text-sm text-[#475569] mt-2">
            Yapay zeka destekli ürün kartı oluşturucu, stok takibi ve Rize mağaza analizi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!catalogSynced && (
            <button
              type="button"
              disabled={seeding}
              onClick={handleSeedCatalog}
              className="btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap"
            >
              {seeding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Rize Kataloğunu Veritabanına Aktar
            </button>
          )}
          <button
            type="button"
            disabled={insightsLoading}
            onClick={handleRunInsights}
            className="btn-outline-accent px-4 py-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap"
          >
            {insightsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            AI Mağaza Analizi Oluştur
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-6 border-b border-[#E2E8F0] pb-8">
        <div>
          <p className="text-xs text-[#475569] mb-1">Aktif Ürün</p>
          <p className="font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
            {products.length}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569] mb-1">Envanter Değeri</p>
          <p className="font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
            {formatTRY(totalInventoryValue)}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569] mb-1">Düşük Stok (≤ 10)</p>
          <p className="font-mono text-2xl font-medium tabular-nums text-[#0F172A]">
            {lowStockCount}
          </p>
        </div>
        <div>
          <p className="text-xs text-[#475569] mb-1">Veritabanı Durumu</p>
          <p className="text-sm font-medium text-[#1D4ED8] mt-1.5">
            {catalogSynced ? 'Firestore Senkronize' : 'Örnek Vitrin Gösteriliyor'}
          </p>
        </div>
      </div>

      {/* AI Insights Output */}
      {insights.length > 0 && (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#0F172A]">Mağaza Analiz Özeti</h2>
            <p className="text-sm text-[#475569]">{insightsHeadline}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {insights.map((item, idx) => (
              <div key={idx} className="border-t border-[#E2E8F0] pt-4 space-y-2">
                <p className="text-xs text-[#1D4ED8] font-medium">Öncelik: {item.priority}</p>
                <h3 className="text-sm font-semibold text-[#0F172A]">{item.title}</h3>
                <p className="text-xs text-[#475569] leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Feedback */}
      {feedback && (
        <p className="text-xs font-medium text-[#1D4ED8] bg-[#F1F5F9] border border-[#E2E8F0] px-4 py-3">
          {feedback}
        </p>
      )}
      {errorMsg && (
        <p className="text-xs font-medium text-[#8C2F2F] bg-[#FFFFFF] border border-[#8C2F2F]/30 px-4 py-3">
          {errorMsg}
        </p>
      )}

      {/* Editor + Product Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#E2E8F0] p-6 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-medium text-[#0F172A]">
              {editingId ? 'Ürünü Düzenle' : 'Yeni Ürün Ekle'}
            </h2>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setForm(EMPTY_FORM);
                }}
                className="text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                Vazgeç
              </button>
            )}
          </div>

          {/* AI Generator Box */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-3">
            <p className="text-xs font-medium text-[#0F172A]">
              Yapay Zeka ile Ürün İçeriği Oluştur
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={aiIdea}
                onChange={(e) => setAiIdea(e.target.value)}
                placeholder="Örn: Kestane balı 450g, Hemşin yöresi"
                className="flex-1 px-3 py-2 text-xs bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
              />
              <button
                type="button"
                disabled={aiGenerating || !aiIdea.trim()}
                onClick={handleGenerateWithAi}
                className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {aiGenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                Oluştur
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveProduct} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Ürün Adı</label>
              <input
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Kategori</label>
                <select
                  value={form.category}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, category: e.target.value as ProductCategory }))
                  }
                  className="w-full px-3 py-2 text-sm border border-[#E2E8F0] bg-white focus:outline-none focus:border-[#1D4ED8]"
                >
                  {VALID_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">SKU</label>
                <input
                  type="text"
                  required
                  value={form.sku}
                  onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                  placeholder="KCKR-BAL-07"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] font-mono focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Fiyat (TRY)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">Stok</label>
                <input
                  type="number"
                  required
                  min={0}
                  value={form.stock}
                  onChange={(e) => setForm((f) => ({ ...f, stock: Number(e.target.value) }))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Açıklama</label>
              <textarea
                rows={3}
                required
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] resize-none focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  İçerik / Malzeme
                </label>
                <input
                  type="text"
                  required
                  value={form.material}
                  onChange={(e) => setForm((f) => ({ ...f, material: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Gramaj / Ölçü
                </label>
                <input
                  type="text"
                  required
                  value={form.dimensions}
                  onChange={(e) => setForm((f) => ({ ...f, dimensions: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Seçenekler (virgülle)
                </label>
                <input
                  type="text"
                  value={form.variantsText}
                  onChange={(e) => setForm((f) => ({ ...f, variantsText: e.target.value }))}
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1">
                  Kısa Not (isteğe bağlı)
                </label>
                <input
                  type="text"
                  value={form.badge}
                  onChange={(e) => setForm((f) => ({ ...f, badge: e.target.value }))}
                  placeholder="Yeni Hasat"
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            {/* Multi-image gallery editor (5 to 8 images) */}
            <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#0F172A]">
                    Ürün Görselleri ({form.imageUrls.filter((u) => u.trim()).length} /{' '}
                    {form.imageUrls.length})
                  </label>
                  <p className="text-[11px] text-[#475569] mt-0.5">
                    En az 5 görsel alanı hazır; ilk görsel vitrinde kapak olarak gösterilir.
                  </p>
                </div>
                {form.imageUrls.length < MAX_IMAGE_SLOTS && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm((f) => ({ ...f, imageUrls: [...f.imageUrls, ''] }))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[11px] font-medium text-[#0F172A] hover:border-[#1D4ED8] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    Görsel Ekle
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {form.imageUrls.map((url, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-lg overflow-hidden border border-[#E2E8F0] bg-[#F1F5F9] shrink-0 flex items-center justify-center">
                      {url.trim() ? (
                        <img
                          src={url.trim()}
                          alt={`Görsel ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[10px] font-mono text-[#64748B]">{idx + 1}</span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <input
                        type="text"
                        value={url}
                        onChange={(e) => {
                          const next = [...form.imageUrls];
                          next[idx] = e.target.value;
                          setForm((f) => ({
                            ...f,
                            imageUrls: next,
                            imageUrl: next.find((u) => u.trim()) || '',
                          }));
                        }}
                        placeholder={
                          idx === 0
                            ? 'Kapak görseli URL (1. görsel)'
                            : `${idx + 1}. görsel URL (detay, açı, paket...)`
                        }
                        className="w-full px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    {idx > 0 && url.trim() && (
                      <button
                        type="button"
                        title="Kapak görseli yap"
                        aria-label={`${idx + 1}. görseli kapak yap`}
                        onClick={() => {
                          const next = [...form.imageUrls];
                          const [chosen] = next.splice(idx, 1);
                          next.unshift(chosen);
                          setForm((f) => ({ ...f, imageUrls: next, imageUrl: chosen }));
                        }}
                        className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#1D4ED8] hover:border-[#1D4ED8] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {(url.trim() || form.imageUrls.length > MIN_IMAGE_SLOTS) && (
                      <button
                        type="button"
                        title={form.imageUrls.length > MIN_IMAGE_SLOTS ? 'Alanı kaldır' : 'Temizle'}
                        aria-label={`${idx + 1}. görseli temizle`}
                        onClick={() => {
                          if (form.imageUrls.length > MIN_IMAGE_SLOTS) {
                            const next = form.imageUrls.filter((_, i) => i !== idx);
                            setForm((f) => ({
                              ...f,
                              imageUrls: next,
                              imageUrl: next.find((u) => u.trim()) || '',
                            }));
                          } else {
                            const next = [...form.imageUrls];
                            next[idx] = '';
                            setForm((f) => ({
                              ...f,
                              imageUrls: next,
                              imageUrl: next.find((u) => u.trim()) || '',
                            }));
                          }
                        }}
                        className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#8C2F2F] hover:border-[#8C2F2F]/40 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="btn-primary w-full py-2.5 text-sm inline-flex items-center justify-center gap-2"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              {editingId ? 'Değişiklikleri Kaydet' : 'Kataloğa Ekle'}
            </button>
          </form>
        </div>

        {/* Product Table */}
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#E2E8F0] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-[#475569] bg-[#F8FAFC]">
                <th className="py-3 px-4 font-medium">Ürün</th>
                <th className="py-3 px-4 font-medium">Kategori</th>
                <th className="py-3 px-4 font-medium text-right">Fiyat</th>
                <th className="py-3 px-4 font-medium text-right">Stok</th>
                <th className="py-3 px-4 font-medium text-right">İşlem</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {products.map((product) => (
                <tr key={product.id} className="hover:bg-[#F8FAFC]/60">
                  <td className="py-3 px-4">
                    <p className="font-medium text-[#0F172A]">{product.title}</p>
                    <p className="font-mono text-[11px] text-[#475569]">
                      {product.sku}
                      {Array.isArray(product.imageUrls) && product.imageUrls.length > 0 && (
                        <span> · {product.imageUrls.length} görsel</span>
                      )}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-[#475569]">{product.category}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0F172A]">
                    {formatTRY(product.price)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0F172A]">
                    {product.stock}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => startEdit(product)}
                      className="text-[#1D4ED8] hover:underline mr-3 cursor-pointer"
                    >
                      Düzenle
                    </button>
                    {product.fromFirestore && (
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(product.id)}
                        aria-label="Sil"
                        className="text-[#64748B] hover:text-[#8C2F2F] align-middle cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
