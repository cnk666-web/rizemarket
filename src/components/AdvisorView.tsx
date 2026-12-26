import { useEffect, useRef, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from '../lib/firestoreCompat';
import { Bookmark, Loader2, Send, Trash2 } from 'lucide-react';
import type { ChatMessage, Product, SavedRecommendation } from '../types';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizeSlugId } from '../lib/validation';
import { ProductVisual } from './ProductVisual';
import { isWomenCraftProduct } from '../lib/womenCraft';
import { WomenCraftBadge } from './WomenCraftBadge';
import { getProductVariantOptions, getVariantOption } from '../lib/productVariants';
import { LiveViewersIndicator } from './LiveViewersIndicator';

interface AdvisorViewProps {
  products: Product[];
  user: User | null;
  onAddToCart: (product: Product, variant: string, quantity: number) => void;
  onSelectProduct: (product: Product) => void;
  onSignIn: () => Promise<void>;
}

const STARTER_PROMPTS = [
  'Evde gerçek mıhlama yapmak için hangi ürünler gerekir?',
  '2.000 TL altı yöresel Rize hediye sepeti önerir misin?',
  'Köy kahvaltısı için bal, peynir ve tereyağı kombinasyonu istiyorum.',
];

export function AdvisorView({
  products,
  user,
  onAddToCart,
  onSelectProduct,
  onSignIn,
}: AdvisorViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hoş geldiniz. Kahvaltı sofranız, mıhlama hazırlığınız ya da sevdiklerinize göndermek istediğiniz yöresel hediye paketi için bütçenizi yazın; Rize seçkimizden en uygun ürünleri önereyim.',
      followUpSuggestions: STARTER_PROMPTS,
    },
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedList, setSavedList] = useState<SavedRecommendation[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [selectedVariantByCard, setSelectedVariantByCard] = useState<Record<string, string>>({});
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    if (!user) {
      setSavedList([]);
      return;
    }
    const uid = user.uid;
    async function fetchSaved() {
      const path = `users/${uid}/recommendations`;
      try {
        const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(15));
        const snap = await getDocs(q);
        setSavedList(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              userId: String(data.userId),
              title: String(data.title),
              summary: String(data.summary),
              recommendedIds: Array.isArray(data.recommendedIds) ? data.recommendedIds : [],
              createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
            };
          }),
        );
      } catch (err) {
        console.error('Saved recommendations load error:', err);
      }
    }
    fetchSaved();
  }, [user]);

  async function sendMessage(textToSend: string) {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setErrorMsg('');
    setLoading(true);

    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory
            .filter((m) => m.id !== 'welcome')
            .slice(-6)
            .map((m) => ({ role: m.role, text: m.text })),
          catalog: products.map((p) => {
            const opts = getProductVariantOptions(p);
            return {
              id: p.id,
              title: p.title,
              category: p.category,
              price: opts[0]?.price ?? p.price,
              stock: p.stock,
              description: p.description,
              material: p.material,
              dimensions: p.dimensions,
              variants: opts.map((o) => o.label),
              variantOptions: opts,
            };
          }),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Danışmandan yanıt alınamadı.');
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: String(data.reply || ''),
        recommendedProductIds: Array.isArray(data.recommendedProductIds)
          ? data.recommendedProductIds
          : [],
        followUpSuggestions: Array.isArray(data.followUpSuggestions)
          ? data.followUpSuggestions
          : [],
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bağlantı hatası oluştu.');
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveRecommendation(msg: ChatMessage) {
    if (!user) {
      await onSignIn();
      return;
    }
    setSavingId(msg.id);
    const recId = sanitizeSlugId(`rec-${Date.now()}`, 'rec');
    const path = `users/${user.uid}/recommendations`;
    const firstRec = products.find((p) => msg.recommendedProductIds?.includes(p.id));
    const title = (firstRec ? `${firstRec.title} Sepeti` : 'Yöresel Öneri Notu').slice(0, 120);
    const summary = msg.text.slice(0, 1200);
    const recommendedIds = (msg.recommendedProductIds || []).slice(0, 8);

    try {
      await setDoc(doc(db, path, recId), {
        userId: user.uid,
        title,
        summary,
        recommendedIds,
        createdAt: serverTimestamp(),
      });
      setSavedList((prev) => [
        { id: recId, userId: user.uid, title, summary, recommendedIds, createdAt: new Date() },
        ...prev,
      ]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `${path}/${recId}`);
    } finally {
      setSavingId(null);
    }
  }

  async function handleDeleteSaved(recId: string) {
    if (!user) return;
    const path = `users/${user.uid}/recommendations`;
    try {
      await deleteDoc(doc(db, path, recId));
      setSavedList((prev) => prev.filter((item) => item.id !== recId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `${path}/${recId}`);
    }
  }

  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-10 md:py-14">
      <div className="mb-10 max-w-2xl">
        <h1 className="font-display text-3xl md:text-4xl font-medium text-[#0F172A] mb-3">
          Yöresel Alışveriş Danışmanı
        </h1>
        <p className="text-sm md:text-base text-[#475569] leading-relaxed">
          Sofranızın kişi sayısını, sevdiğiniz tatları veya hediye bütçenizi yazın; danışmanımız
          yalnızca mevcut Rize ürünlerimiz arasından size özel bir sepet önersin.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Conversation Panel */}
        <div className="lg:col-span-8 bg-[#FFFFFF] border border-[#E2E8F0] flex flex-col min-h-[540px] max-h-[72vh]">
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {messages.map((msg) => {
              const recommendedProducts = (msg.recommendedProductIds || [])
                .map((id) => products.find((p) => p.id === id))
                .filter((p): p is Product => Boolean(p));

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#EA580C] text-white'
                        : 'bg-[#F8FAFC] text-[#0F172A] border border-[#E2E8F0]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  </div>

                  {msg.role === 'assistant' && recommendedProducts.length > 0 && (
                    <div className="mt-4 w-full grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {recommendedProducts.map((prod) => {
                        const isRizespor = prod.category === 'Rizespor';
                        const isWomenCraft = isWomenCraftProduct(prod);
                        const variantOptions = getProductVariantOptions(prod);
                        const cardKey = `${msg.id}::${prod.id}`;
                        const activeLabel =
                          selectedVariantByCard[cardKey] ?? variantOptions[0]?.label ?? 'Standart';
                        const activeOpt = getVariantOption(prod, activeLabel);
                        const outOfStock = activeOpt.stock <= 0;

                        return (
                          <div
                            key={prod.id}
                            className={`border flex flex-col justify-between group overflow-hidden ${
                              isRizespor
                                ? 'rizespor-card-unified rounded-xl'
                                : 'border-[#E2E8F0] bg-[#FFFFFF]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => onSelectProduct(prod)}
                              className="text-left cursor-pointer block flex-1 flex flex-col"
                            >
                              <div className={isRizespor ? 'p-2.5 pb-1.5' : ''}>
                                <div
                                  className={
                                    isRizespor
                                      ? 'rizespor-photo-frame keep-light relative rounded-lg overflow-hidden'
                                      : 'relative'
                                  }
                                >
                                  <ProductVisual
                                    imageUrl={prod.imageUrl}
                                    svgVariant={prod.svgVariant}
                                    title={prod.title}
                                    category={prod.category}
                                    className="aspect-[4/3] w-full"
                                  />
                                  {isWomenCraft && (
                                    <WomenCraftBadge
                                      variant="overlay"
                                      className="absolute bottom-2 left-2"
                                    />
                                  )}
                                </div>
                              </div>
                              <div className={isRizespor ? 'rizespor-panel-jersey px-3 pt-2.5 pb-2 flex-1' : 'p-3 pb-2'}>
                                <p
                                  className={`text-[11px] ${
                                    isRizespor ? 'text-[#86EFAC] font-semibold' : 'text-[#475569]'
                                  }`}
                                >
                                  {prod.category}
                                </p>
                                <p
                                  className={`text-sm font-semibold leading-snug mt-0.5 line-clamp-1 ${
                                    isRizespor ? 'text-white' : 'text-[#0F172A]'
                                  }`}
                                >
                                  {prod.title}
                                </p>
                                <div className="mt-1 flex items-center justify-between gap-2">
                                  <p
                                    className={`font-mono text-xs tabular-nums ${
                                      isRizespor ? 'text-white font-bold' : 'text-[#0F172A] font-semibold'
                                    }`}
                                  >
                                    {formatTRY(activeOpt.price)}
                                  </p>
                                  {!outOfStock && (
                                    <LiveViewersIndicator
                                      product={prod}
                                      variant="card"
                                      tone={isRizespor ? 'rizespor' : 'default'}
                                    />
                                  )}
                                </div>
                              </div>
                            </button>
                            <div
                              className={
                                isRizespor
                                  ? 'rizespor-panel-jersey px-3 pb-3 pt-1 space-y-2'
                                  : 'px-3 pb-3 pt-1 space-y-2'
                              }
                            >
                              {variantOptions.length > 1 && (
                                <div className="flex flex-wrap gap-1">
                                  {variantOptions.slice(0, 3).map((opt) => {
                                    const selected = opt.label === activeOpt.label;
                                    return (
                                      <button
                                        key={opt.label}
                                        type="button"
                                        onClick={() =>
                                          setSelectedVariantByCard((prev) => ({
                                            ...prev,
                                            [cardKey]: opt.label,
                                          }))
                                        }
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                                          isRizespor
                                            ? selected
                                              ? 'border-[#86EFAC] bg-[#00944E]/60 text-white'
                                              : 'border-white/25 bg-white/10 text-white/80 hover:border-white/55'
                                            : selected
                                              ? 'border-[#EA580C] bg-[#FFF7ED] text-[#C2410C]'
                                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#94A3B8]'
                                        }`}
                                      >
                                        {opt.label} · {formatTRY(opt.price)}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              <button
                                type="button"
                                disabled={outOfStock}
                                onClick={() => onAddToCart(prod, activeOpt.label, 1)}
                                className={
                                  isRizespor
                                    ? 'rizespor-btn-jersey w-full py-2 text-xs rounded-lg cursor-pointer disabled:opacity-50'
                                    : 'btn-outline-accent w-full py-2 text-xs'
                                }
                              >
                                {outOfStock ? 'Stokta Yok' : 'Sepete Ekle'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {msg.role === 'assistant' && msg.id !== 'welcome' && (
                    <div className="mt-2.5 flex items-center gap-4">
                      <button
                        type="button"
                        disabled={savingId === msg.id}
                        onClick={() => handleSaveRecommendation(msg)}
                        className="inline-flex items-center gap-1.5 text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        {savingId === msg.id ? 'Kaydediliyor...' : 'Öneriyi Kaydet'}
                      </button>
                    </div>
                  )}

                  {msg.role === 'assistant' &&
                    msg.followUpSuggestions &&
                    msg.followUpSuggestions.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {msg.followUpSuggestions.map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => sendMessage(prompt)}
                            className="btn-secondary px-3 py-1.5 text-xs text-left"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-[#475569]">
                <Loader2 className="w-4 h-4 animate-spin text-[#EA580C]" />
                <span>Ürün seçkisi taranıyor...</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="p-4 border-t border-[#E2E8F0] bg-[#F8FAFC]">
            {errorMsg && <p className="text-xs text-[#8C2F2F] mb-2">{errorMsg}</p>}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage(input);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Örn: Ailem için mıhlama ve baldan oluşan hediye paketi arıyorum..."
                className="flex-1 px-4 py-2.5 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="btn-primary px-5 py-2.5 text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Send className="w-4 h-4" />
                Gönder
              </button>
            </form>
          </div>
        </div>

        {/* Saved Recommendations Sidebar */}
        <aside className="lg:col-span-4 space-y-4">
          <div className="border-t border-[#E2E8F0] pt-4">
            <h2 className="text-sm font-semibold text-[#0F172A] mb-1">Kaydedilen Sepet Önerileri</h2>
            <p className="text-xs text-[#475569] mb-4">
              Beğendiğiniz yöresel kombinasyonları hesabınıza kaydedip daha sonra dönebilirsiniz.
            </p>

            {!user ? (
              <div className="bg-[#FFFFFF] border border-[#E2E8F0] p-5 space-y-3">
                <p className="text-xs text-[#475569] leading-relaxed">
                  Öneri notlarınızı kalıcı olarak saklamak için Google hesabınızla giriş yapın.
                </p>
                <button
                  type="button"
                  onClick={onSignIn}
                  className="btn-primary px-4 py-2 text-xs"
                >
                  Google ile Giriş Yap
                </button>
              </div>
            ) : savedList.length === 0 ? (
              <p className="text-xs text-[#475569] bg-[#FFFFFF] border border-[#E2E8F0] p-5">
                Henüz kaydedilmiş bir öneriniz yok.
              </p>
            ) : (
              <div className="space-y-3">
                {savedList.map((rec) => (
                  <div key={rec.id} className="bg-[#FFFFFF] border border-[#E2E8F0] p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-xs font-semibold text-[#0F172A]">{rec.title}</h3>
                      <button
                        type="button"
                        onClick={() => handleDeleteSaved(rec.id)}
                        aria-label="Kaydı sil"
                        className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed line-clamp-3">
                      {rec.summary}
                    </p>
                    {rec.recommendedIds.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {rec.recommendedIds.map((pid) => {
                          const prod = products.find((p) => p.id === pid);
                          if (!prod) return null;
                          return (
                            <button
                              key={pid}
                              type="button"
                              onClick={() => onSelectProduct(prod)}
                              className="text-[11px] underline underline-offset-2 text-[#EA580C] hover:text-[#C2410C] cursor-pointer"
                            >
                              {prod.title}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
