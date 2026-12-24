import { useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Loader2,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Trash2,
} from 'lucide-react';
import type { ActiveView, CartItem, PaymentMethod, UserProfile } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizeSlugId, validateOrderForm } from '../lib/validation';
import { ProductVisual } from './ProductVisual';

interface CartViewProps {
  items: CartItem[];
  user: User | null;
  userProfile: UserProfile | null;
  catalogSynced: boolean;
  onNavigate: (view: ActiveView) => void;
  onUpdateQuantity: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onClearCart: () => void;
  onOpenAuth: () => void;
  onOrderComplete: (orderNumber: string) => void;
}

export function CartView({
  items,
  user,
  userProfile,
  catalogSynced,
  onNavigate,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOpenAuth,
  onOrderComplete,
}: CartViewProps) {
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingCity, setShippingCity] = useState('İstanbul');
  const [postalCode, setPostalCode] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Kapıda Ödeme');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState('');

  useEffect(() => {
    if (userProfile) {
      setCustomerName((prev) => prev || userProfile.fullName);
      setCustomerPhone((prev) => prev || userProfile.phone);
      setShippingAddress((prev) => prev || userProfile.address);
      setShippingCity((prev) => (prev === 'İstanbul' && userProfile.city ? userProfile.city : prev));
      setPostalCode((prev) => prev || userProfile.postalCode);
    } else if (user?.displayName) {
      setCustomerName((prev) => prev || user.displayName || '');
    }
  }, [userProfile, user]);

  const subtotal = Math.round(items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0));
  const shippingFee =
    items.length === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
  const total = subtotal + shippingFee;
  const remainingForFreeShipping = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
  const totalItemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (!user) {
      setErrorMsg('Siparişi kaydetmek için lütfen giriş yapın veya üye olun.');
      return;
    }

    if (!user.emailVerified) {
      setErrorMsg(
        'Sipariş oluşturmak için lütfen e-posta adresinizi doğrulayın (Hesabım sayfasından tekrar gönderebilirsiniz).',
      );
      return;
    }

    if (!catalogSynced) {
      setErrorMsg(
        'Örnek ürünler henüz veritabanına aktarılmamış. Yönetim panelinden kataloğu yükledikten sonra sipariş verebilirsiniz.',
      );
      return;
    }

    const validationError = validateOrderForm({
      customerName,
      customerPhone,
      shippingAddress,
      shippingCity,
      postalCode,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setSubmitting(true);
    const orderNumber = `KCKR-${Math.floor(100000 + Math.random() * 900000)}`;
    const orderId = sanitizeSlugId(`ord-${Date.now()}-${Math.floor(Math.random() * 999)}`, 'ord');

    try {
      const batch = writeBatch(db);
      const orderRef = doc(db, 'orders', orderId);

      batch.set(orderRef, {
        orderNumber,
        userId: user.uid,
        customerName: customerName.trim().slice(0, 120),
        customerPhone: customerPhone.trim().slice(0, 30),
        shippingAddress: shippingAddress.trim().slice(0, 300),
        shippingCity: shippingCity.trim().slice(0, 60),
        postalCode: postalCode.trim().slice(0, 16),
        paymentMethod,
        status: 'Hazırlanıyor',
        subtotal,
        shippingFee,
        total,
        itemCount: totalItemCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      items.forEach((item, index) => {
        const itemId = sanitizeSlugId(`item-${index}-${item.productId}`, `item-${index}`);
        const itemRef = doc(db, 'orders', orderId, 'items', itemId);
        batch.set(itemRef, {
          orderId,
          productId: item.productId,
          title: item.title.slice(0, 120),
          variant: item.variant.slice(0, 80),
          quantity: item.quantity,
          unitPrice: Math.round(item.unitPrice),
          imageUrl: (item.imageUrl || '').slice(0, 300),
          svgVariant: (item.svgVariant || '').slice(0, 40),
        });
      });

      await batch.commit();
      setConfirmedOrderNumber(orderNumber);
      setStep('done');
      onClearCart();
      onOrderComplete(orderNumber);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error
            ? 'Sipariş kaydedilemedi. Lütfen bilgilerinizin doğru olduğunu ve hesabınızın doğrulandığını kontrol edin.'
            : 'Sipariş kaydedilirken hata oluştu.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-8 md:py-12 space-y-8">
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => (step === 'checkout' ? setStep('cart') : onNavigate('store'))}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {step === 'checkout' ? 'Sepete Dön' : 'Alışverişe Devam Et'}
          </button>
          <h1 className="font-display text-2xl md:text-3xl font-semibold text-[#0F172A]">
            {step === 'cart'
              ? `Sepetim (${totalItemCount})`
              : step === 'checkout'
                ? 'Teslimat ve Ödeme'
                : 'Sipariş Onayı'}
          </h1>
        </div>

        {step !== 'done' && items.length > 0 && (
          <div className="flex items-center gap-3 text-xs">
            <span
              className={`font-medium ${step === 'cart' ? 'text-[#1D4ED8]' : 'text-[#64748B]'}`}
            >
              1. Sepet
            </span>
            <span className="text-[#CBD5E1]" aria-hidden="true">
              /
            </span>
            <span
              className={`font-medium ${
                step === 'checkout' ? 'text-[#1D4ED8]' : 'text-[#64748B]'
              }`}
            >
              2. Teslimat ve Ödeme
            </span>
          </div>
        )}
      </div>

      {/* Done state */}
      {step === 'done' ? (
        <div className="max-w-lg mx-auto bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-8 md:p-10 text-center space-y-5">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#1D4ED8] text-white flex items-center justify-center">
            <Check className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#475569] tabular-nums">
              Sipariş No: {confirmedOrderNumber}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
              Siparişiniz onaylandı
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Yöresel ürünleriniz soğuk zincir ve özenli paketleme ile hazırlanıyor. Durumunu
              Siparişler sayfasından takip edebilirsiniz.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setStep('cart');
                onNavigate('orders');
              }}
              className="btn-primary px-6 py-2.5 text-sm"
            >
              Siparişlerime Git
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('cart');
                onNavigate('store');
              }}
              className="btn-secondary px-6 py-2.5 text-sm"
            >
              Alışverişe Dön
            </button>
          </div>
        </div>
      ) : items.length === 0 ? (
        /* Empty state */
        <div className="max-w-lg mx-auto bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-10 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center">
            <ShoppingBag className="w-5 h-5" />
          </div>
          <h2 className="font-display text-xl font-semibold text-[#0F172A]">Sepetiniz şu an boş</h2>
          <p className="text-sm text-[#475569] leading-relaxed">
            Bal, peynir, tereyağı, ilk hasat çay ve Rize hediyeliklerinden ekleyebilir veya
            danışmanımızdan özel paket önerisi alabilirsiniz.
          </p>
          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('store')}
              className="btn-primary px-6 py-2.5 text-sm"
            >
              Ürünleri İncele
            </button>
            <button
              type="button"
              onClick={() => onNavigate('advisor')}
              className="btn-secondary px-6 py-2.5 text-sm"
            >
              Hediye Önerisi Al
            </button>
          </div>
        </div>
      ) : (
        /* Main 2-column cart / checkout layout */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left column: Items or Checkout form */}
          <div className="lg:col-span-8">
            {step === 'cart' ? (
              <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg overflow-hidden">
                <div className="px-5 md:px-6 py-4 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                  {remainingForFreeShipping > 0 ? (
                    <span className="text-[#475569] tabular-nums">
                      Ücretsiz kargo için{' '}
                      <strong className="text-[#0F172A] font-semibold">
                        {formatTRY(remainingForFreeShipping)}
                      </strong>{' '}
                      daha ekleyin.
                    </span>
                  ) : (
                    <span className="text-[#1D4ED8] font-medium">
                      Siparişiniz ücretsiz kargo kapsamındadır.
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={onClearCart}
                    className="text-[#64748B] hover:text-[#8C2F2F] underline underline-offset-4 cursor-pointer"
                  >
                    Sepeti Temizle
                  </button>
                </div>

                <ul className="divide-y divide-[#E2E8F0]">
                  {items.map((item) => (
                    <li
                      key={`${item.productId}-${item.variant}`}
                      className="p-5 md:p-6 flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5"
                    >
                      <ProductVisual
                        imageUrl={item.imageUrl}
                        svgVariant={item.svgVariant}
                        title={item.title}
                        category={item.category}
                        className="w-24 h-24 rounded-md overflow-hidden shrink-0"
                      />

                      <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs text-[#64748B]">{item.category}</p>
                          <p className="font-display text-base font-medium text-[#0F172A]">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#475569]">{item.variant}</p>
                          <p className="text-xs text-[#64748B] tabular-nums">
                            Birim: {formatTRY(item.unitPrice)}
                          </p>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                          <div className="flex items-center rounded-md border border-[#E2E8F0] bg-[#FFFFFF]">
                            <button
                              type="button"
                              aria-label="Adedi azalt"
                              onClick={() => onUpdateQuantity(item.productId, item.variant, -1)}
                              className="w-8 h-8 text-sm hover:bg-[#F8FAFC] cursor-pointer"
                            >
                              −
                            </button>
                            <span className="w-8 text-center text-xs font-medium tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="Adedi artır"
                              onClick={() => onUpdateQuantity(item.productId, item.variant, 1)}
                              className="w-8 h-8 text-sm hover:bg-[#F8FAFC] cursor-pointer"
                            >
                              +
                            </button>
                          </div>

                          <span className="min-w-[84px] text-right text-sm font-semibold tabular-nums text-[#0F172A]">
                            {formatTRY(item.unitPrice * item.quantity)}
                          </span>

                          <button
                            type="button"
                            onClick={() => onRemoveItem(item.productId, item.variant)}
                            aria-label="Ürünü kaldır"
                            className="text-[#64748B] hover:text-[#8C2F2F] p-1.5 rounded-md hover:bg-[#F8FAFC] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <form
                id="checkout-form"
                onSubmit={handleCheckoutSubmit}
                className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6 md:p-8 space-y-5"
              >
                {!user && (
                  <div className="rounded-md bg-[#F1F5F9] border border-[#E2E8F0] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#0F172A] leading-relaxed">
                      Siparişinizi güvenle kaydetmek ve takip etmek için e-posta, Google veya
                      Facebook ile giriş yapın.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="btn-primary px-4 py-2 text-xs whitespace-nowrap shrink-0"
                    >
                      Giriş Yap / Üye Ol
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                      Ad Soyad
                    </label>
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Örn: Ahmet Yılmaz"
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                      Telefon
                    </label>
                    <input
                      type="tel"
                      required
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="05XX XXX XX XX"
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] tabular-nums focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                    Açık Adres
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Mahalle, sokak, bina ve daire numarası"
                    className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8] resize-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1.5">Şehir</label>
                    <input
                      type="text"
                      required
                      value={shippingCity}
                      onChange={(e) => setShippingCity(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                      Posta Kodu
                    </label>
                    <input
                      type="text"
                      required
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      placeholder="53000"
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] tabular-nums focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-2">
                    Ödeme Yöntemi
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    {(['Kapıda Ödeme', 'Kredi Kartı'] as PaymentMethod[]).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPaymentMethod(method)}
                        className={`py-2.5 px-3 rounded-xl text-xs font-medium border cursor-pointer transition-all active:scale-[0.985] ${
                          paymentMethod === method
                            ? 'border-[#1D4ED8] bg-[#EFF6FF] text-[#1D4ED8] ring-1 ring-[#1D4ED8]/30 font-semibold'
                            : 'border-[#CBD5E1] bg-white text-[#0F172A] hover:border-[#94A3B8]'
                        }`}
                      >
                        {method}
                      </button>
                    ))}
                  </div>
                  {paymentMethod === 'Kredi Kartı' && (
                    <p className="text-[11px] text-[#475569] mt-2">
                      Demo ortamında gerçek kart çekimi yapılmaz; siparişiniz kayıt altına alınır.
                    </p>
                  )}
                </div>

                {errorMsg && (
                  <p className="text-xs text-[#8C2F2F] leading-relaxed">{errorMsg}</p>
                )}
              </form>
            )}
          </div>

          {/* Right column: Sticky Order Summary */}
          <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">Sipariş Özeti</h2>

            {step === 'checkout' && (
              <ul className="space-y-2.5 border-b border-[#E2E8F0] pb-4 text-xs">
                {items.map((item) => (
                  <li
                    key={`${item.productId}-${item.variant}`}
                    className="flex items-start justify-between gap-3"
                  >
                    <span className="text-[#475569] min-w-0 truncate">
                      {item.quantity}× {item.title}
                    </span>
                    <span className="font-medium tabular-nums text-[#0F172A] shrink-0">
                      {formatTRY(item.unitPrice * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between text-[#475569]">
                <span>Ara toplam</span>
                <span className="tabular-nums">{formatTRY(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#475569]">
                <span>Kargo</span>
                <span className="tabular-nums">
                  {shippingFee === 0 ? 'Ücretsiz' : formatTRY(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between text-base font-semibold text-[#0F172A] pt-3 border-t border-[#E2E8F0]">
                <span>Toplam</span>
                <span className="tabular-nums">{formatTRY(total)}</span>
              </div>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => {
                  setStep('checkout');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="btn-primary w-full py-3 text-sm"
              >
                Siparişi Tamamla
              </button>
            ) : (
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="btn-secondary px-4 py-3 text-sm"
                >
                  Geri
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting}
                  className="btn-primary flex-1 py-3 text-sm flex items-center justify-center gap-2"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Onayla · {formatTRY(total)}
                </button>
              </div>
            )}

            <div className="pt-4 border-t border-[#E2E8F0] space-y-2 text-xs text-[#475569]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span>256-bit Güvenli Ödeme</span>
              </div>
              <div className="flex items-center gap-2">
                <Snowflake className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span>Soğuk Zincir Buz Akülü Gönderim</span>
              </div>
              <div className="flex items-center gap-2">
                <BadgeCheck className="w-4 h-4 text-[#1D4ED8] shrink-0" />
                <span>%100 Katkısız Yöresel Garanti</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
