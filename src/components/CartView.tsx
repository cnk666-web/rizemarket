import { useEffect, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from '../lib/firestoreCompat';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Copy,
  KeyRound,
  Loader2,
  LogIn,
  PackageSearch,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { ActiveView, CartItem, CouponRecord, PaymentMethod, UserProfile } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildItemsSummary,
  generateTrackingCode,
  maskRecipientName,
  saveRecentTrackingCode,
} from '../lib/orderTracking';
import { sanitizeCouponCode, sanitizeSlugId, validateOrderForm } from '../lib/validation';
import { ProductVisual } from './ProductVisual';

interface CartViewProps {
  items: CartItem[];
  user: User | null;
  userProfile: UserProfile | null;
  catalogSynced: boolean;
  freeShippingThreshold?: number;
  standardShippingFee?: number;
  onNavigate: (view: ActiveView) => void;
  onUpdateQuantity: (productId: string, variant: string, delta: number) => void;
  onRemoveItem: (productId: string, variant: string) => void;
  onClearCart: () => void;
  onOpenAuth: () => void;
  onOrderComplete: (orderNumber: string, trackingCode: string) => void;
  onTrackOrder: (trackingCode: string) => void;
}

export function CartView({
  items,
  user,
  userProfile,
  catalogSynced,
  freeShippingThreshold = FREE_SHIPPING_THRESHOLD,
  standardShippingFee = STANDARD_SHIPPING_FEE,
  onNavigate,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onOpenAuth,
  onOrderComplete,
  onTrackOrder,
}: CartViewProps) {
  const [step, setStep] = useState<'cart' | 'checkout' | 'done'>('cart');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [shippingCity, setShippingCity] = useState('İstanbul');
  const [postalCode, setPostalCode] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Kapıda Ödeme');
  const [couponInput, setCouponInput] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<CouponRecord | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState('');
  const [confirmedTrackingCode, setConfirmedTrackingCode] = useState('');
  const [confirmedAsGuest, setConfirmedAsGuest] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const isVerifiedMember = Boolean(user && user.emailVerified);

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

  const eligibleSubtotal = appliedCoupon
    ? appliedCoupon.category === 'Tümü'
      ? subtotal
      : Math.round(
          items
            .filter((item) => item.category === appliedCoupon.category)
            .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0),
        )
    : 0;

  const couponStillValid =
    Boolean(appliedCoupon) &&
    subtotal >= (appliedCoupon?.minCartAmount || 0) &&
    eligibleSubtotal > 0;

  const discountAmount = couponStillValid && appliedCoupon
    ? Math.min(
        subtotal,
        appliedCoupon.discountType === 'percent'
          ? Math.round((eligibleSubtotal * appliedCoupon.discountValue) / 100)
          : Math.round(Math.min(eligibleSubtotal, appliedCoupon.discountValue)),
      )
    : 0;

  const shippingFee =
    items.length === 0 || subtotal >= freeShippingThreshold ? 0 : standardShippingFee;
  const total = Math.max(0, subtotal + shippingFee - discountAmount);
  const remainingForFreeShipping = Math.max(0, freeShippingThreshold - subtotal);
  const totalItemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  // Auto-apply best eligible campaign coupon when user has not entered one manually
  useEffect(() => {
    if (appliedCoupon || items.length === 0) return;
    let cancelled = false;
    async function checkAutoCampaigns() {
      try {
        const snap = await getDocs(
          query(
            collection(db, 'coupons'),
            where('active', '==', true),
            where('autoApply', '==', true),
            limit(5),
          ),
        );
        if (cancelled || snap.empty) return;
        const todayIso = new Date().toISOString().slice(0, 10);
        for (const d of snap.docs) {
          const data = d.data();
          const expiresAt = data.expiresAt ? String(data.expiresAt) : '';
          if (expiresAt && expiresAt < todayIso) continue;
          const usageLimit = Number(data.usageLimit) || 0;
          const usedCount = Number(data.usedCount) || 0;
          if (usageLimit > 0 && usedCount >= usageLimit) continue;
          const minCart = Number(data.minCartAmount) || 0;
          if (subtotal < minCart) continue;
          const cat = String(data.category || 'Tümü');
          const matchesCat = cat === 'Tümü' || items.some((i) => i.category === cat);
          if (!matchesCat) continue;
          setAppliedCoupon({
            id: d.id,
            code: String(data.code || ''),
            title: String(data.title || ''),
            description: String(data.description || ''),
            discountType: data.discountType === 'percent' ? 'percent' : 'fixed',
            discountValue: Number(data.discountValue) || 0,
            minCartAmount: minCart,
            category: cat,
            expiresLabel: String(data.expiresLabel || ''),
            expiresAt,
            perUserLimit: Number(data.perUserLimit) || 0,
            autoApply: true,
            usageLimit,
            usedCount,
            active: true,
          });
          break;
        }
      } catch {
        // Non-blocking auto-campaign check
      }
    }
    void checkAutoCampaigns();
    return () => {
      cancelled = true;
    };
  }, [appliedCoupon, items, subtotal]);

  async function handleApplyCoupon() {
    setCouponError('');
    const code = sanitizeCouponCode(couponInput);
    if (code.length < 3) {
      setCouponError('Geçerli bir kupon kodu girin.');
      return;
    }
    setCouponLoading(true);
    try {
      const snap = await getDocs(
        query(collection(db, 'coupons'), where('code', '==', code), limit(1)),
      );
      if (snap.empty) {
        setAppliedCoupon(null);
        setCouponError('Bu kupon kodu bulunamadı.');
        return;
      }
      const d = snap.docs[0];
      const data = d.data();
      const coupon: CouponRecord = {
        id: d.id,
        code: String(data.code || ''),
        title: String(data.title || ''),
        description: String(data.description || ''),
        discountType: data.discountType === 'percent' ? 'percent' : 'fixed',
        discountValue: Number(data.discountValue) || 0,
        minCartAmount: Number(data.minCartAmount) || 0,
        category: String(data.category || 'Tümü'),
        expiresLabel: String(data.expiresLabel || ''),
        expiresAt: data.expiresAt ? String(data.expiresAt) : '',
        perUserLimit: Number(data.perUserLimit) || 0,
        autoApply: data.autoApply === true,
        usageLimit: Number(data.usageLimit) || 0,
        usedCount: Number(data.usedCount) || 0,
        active: data.active === true,
      };
      if (!coupon.active) {
        setAppliedCoupon(null);
        setCouponError('Bu kupon şu anda aktif değil.');
        return;
      }
      const todayIso = new Date().toISOString().slice(0, 10);
      if (coupon.expiresAt && coupon.expiresAt < todayIso) {
        setAppliedCoupon(null);
        setCouponError(`Bu kuponun geçerlilik süresi (${coupon.expiresAt}) dolmuştur.`);
        return;
      }
      if (coupon.usageLimit > 0 && coupon.usedCount >= coupon.usageLimit) {
        setAppliedCoupon(null);
        setCouponError('Bu kuponun kullanım limiti dolmuştur.');
        return;
      }
      if (subtotal < coupon.minCartAmount) {
        setAppliedCoupon(null);
        setCouponError(
          `Bu kupon en az ${formatTRY(coupon.minCartAmount)} tutarındaki sepetlerde geçerlidir.`,
        );
        return;
      }
      const hasCategoryMatch =
        coupon.category === 'Tümü' || items.some((i) => i.category === coupon.category);
      if (!hasCategoryMatch) {
        setAppliedCoupon(null);
        setCouponError(`Bu kupon yalnızca "${coupon.category}" kategorisindeki ürünlerde geçerlidir.`);
        return;
      }
      setAppliedCoupon(coupon);
      setCouponInput(coupon.code);
    } catch {
      setAppliedCoupon(null);
      setCouponError('Kupon doğrulanamadı. Lütfen tekrar deneyin.');
    } finally {
      setCouponLoading(false);
    }
  }

  async function handleCopyTrackingCode() {
    if (!confirmedTrackingCode) return;
    try {
      await navigator.clipboard.writeText(confirmedTrackingCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2400);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCheckoutSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const hasUnsyncedItems = items.some((item) => !item.fromFirestore);
    if (!catalogSynced && hasUnsyncedItems) {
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
    const isGuestCheckout = !isVerifiedMember;
    const orderNumber = `KCKR-${Math.floor(100000 + Math.random() * 900000)}`;
    const trackingCode = generateTrackingCode();
    const orderId = sanitizeSlugId(`ord-${Date.now()}-${Math.floor(Math.random() * 999)}`, 'ord');
    const cleanCity = shippingCity.trim().slice(0, 60);
    const recipientLabel = maskRecipientName(customerName);
    const itemsSummary = buildItemsSummary(items);

    try {
      const batch = writeBatch(db);
      const orderRef = doc(db, 'orders', orderId);
      const trackingRef = doc(db, 'orderTracking', trackingCode);

      const cleanNote = customerNote.trim().slice(0, 500);
      const validCouponCode = discountAmount > 0 && appliedCoupon ? appliedCoupon.code : '';

      batch.set(orderRef, {
        orderNumber,
        userId: isGuestCheckout ? 'guest' : user!.uid,
        isGuest: isGuestCheckout,
        trackingCode,
        customerName: customerName.trim().slice(0, 120),
        customerPhone: customerPhone.trim().slice(0, 30),
        shippingAddress: shippingAddress.trim().slice(0, 300),
        shippingCity: cleanCity,
        postalCode: postalCode.trim().slice(0, 16),
        paymentMethod,
        paymentStatus: 'Ödeme Bekliyor',
        status: 'Hazırlanıyor',
        returnStatus: 'Yok',
        source: 'web',
        subtotal,
        shippingFee,
        ...(discountAmount > 0 ? { discountAmount } : {}),
        ...(validCouponCode ? { couponCode: validCouponCode } : {}),
        ...(cleanNote ? { customerNote: cleanNote } : {}),
        stockAdjusted: false,
        total,
        itemCount: totalItemCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(trackingRef, {
        trackingCode,
        orderNumber,
        orderId,
        isGuest: isGuestCheckout,
        recipientLabel,
        shippingCity: cleanCity,
        paymentMethod,
        status: 'Hazırlanıyor',
        subtotal,
        shippingFee,
        ...(discountAmount > 0 ? { discountAmount } : {}),
        total,
        itemCount: totalItemCount,
        itemsSummary,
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
          category: (item.category || 'Hediyelik Eşya').slice(0, 60),
          quantity: item.quantity,
          unitPrice: Math.round(item.unitPrice),
          imageUrl: (item.imageUrl || '').slice(0, 300),
          svgVariant: (item.svgVariant || '').slice(0, 40),
        });
      });

      await batch.commit();

      saveRecentTrackingCode({
        trackingCode,
        orderNumber,
        total,
        createdAtIso: new Date().toISOString(),
      });

      setConfirmedOrderNumber(orderNumber);
      setConfirmedTrackingCode(trackingCode);
      setConfirmedAsGuest(isGuestCheckout);
      setCopiedCode(false);
      setStep('done');
      onClearCart();
      onOrderComplete(orderNumber, trackingCode);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.WRITE, `orders/${orderId}`);
      } catch (wrapped) {
        setErrorMsg(
          wrapped instanceof Error
            ? 'Sipariş kaydedilemedi. Lütfen teslimat bilgilerinizi kontrol edip tekrar deneyin.'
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

        <div className="flex flex-wrap items-center gap-4">
          {step !== 'done' && (
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#EA580C] cursor-pointer"
            >
              <PackageSearch className="w-3.5 h-3.5 text-[#EA580C]" />
              Kodla Sipariş Takip Et
            </button>
          )}

          {step !== 'done' && items.length > 0 && (
            <div className="flex items-center gap-3 text-xs">
              <span
                className={`font-medium ${step === 'cart' ? 'text-[#EA580C]' : 'text-[#64748B]'}`}
              >
                1. Sepet
              </span>
              <span className="text-[#CBD5E1]" aria-hidden="true">
                /
              </span>
              <span
                className={`font-medium ${
                  step === 'checkout' ? 'text-[#EA580C]' : 'text-[#64748B]'
                }`}
              >
                2. Teslimat ve Ödeme
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Done state */}
      {step === 'done' ? (
        <div className="max-w-xl mx-auto bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-7 md:p-10 text-center space-y-6">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#EA580C] text-white flex items-center justify-center">
            <Check className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-[#475569] tabular-nums">
              Sipariş No: {confirmedOrderNumber}
              {confirmedAsGuest ? ' · Üyeliksiz Sipariş' : ''}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#0F172A]">
              Siparişiniz onaylandı
            </h2>
            <p className="text-sm text-[#475569] leading-relaxed">
              Yöresel ürünleriniz soğuk zincir ve özenli paketleme ile hazırlanıyor. Aşağıdaki
              takip kodu ile üye olmadan siparişinizin güncel durumunu site üzerinden takip
              edebilirsiniz.
            </p>
          </div>

          {/* Tracking Code Box */}
          <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-5 space-y-3">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C]">
              <KeyRound className="w-3.5 h-3.5" />
              Sipariş Takip Kodunuz
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <code className="font-mono text-xl md:text-2xl font-bold tracking-wider text-[#0F172A] bg-[#FFFFFF] border border-[#FED7AA] rounded-lg px-4 py-2 select-all">
                {confirmedTrackingCode}
              </code>
              <button
                type="button"
                onClick={handleCopyTrackingCode}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold border border-[#FED7AA] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                    <span className="text-[#16A34A]">Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Kodu Kopyala</span>
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-[#475569] leading-relaxed">
              Bu kodu not almanız yeterlidir. Üst menüdeki <strong>Siparişler</strong> sayfasına
              girerek kargo ve hazırlık aşamalarını anlık görebilirsiniz.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => {
                const code = confirmedTrackingCode;
                setStep('cart');
                onTrackOrder(code);
              }}
              className="btn-primary px-6 py-2.5 text-sm inline-flex items-center justify-center gap-2"
            >
              <PackageSearch className="w-4 h-4" />
              Siparişimi Takip Et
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
            Bal, peynir, tereyağı, ilk hasat çay ve Rize hediyeliklerinden ekleyebilir veya mevcut
            siparişinizi takip kodunuzla sorgulayabilirsiniz.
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
              onClick={() => onNavigate('orders')}
              className="btn-secondary px-6 py-2.5 text-sm inline-flex items-center justify-center gap-1.5"
            >
              <PackageSearch className="w-4 h-4" />
              Sipariş Takip Et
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
                    <span className="text-[#EA580C] font-medium">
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
                {/* Guest vs Member Checkout Selection */}
                {!user ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[#EA580C] bg-[#FFF7ED] p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#EA580C]">
                          <KeyRound className="w-3.5 h-3.5" />
                          Üye Olmadan Satın Al
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#EA580C]">
                          <Check className="w-3.5 h-3.5" />
                          Seçili
                        </span>
                      </div>
                      <p className="text-[11px] text-[#475569] leading-relaxed">
                        Kayıt gerekmez. Sipariş onaylandığında size özel takip kodu verilir.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#CBD5E1] hover:bg-[#FFFFFF] p-4 text-left space-y-1.5 transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
                        <LogIn className="w-3.5 h-3.5 text-[#475569]" />
                        Üye Girişi ile Devam Et
                      </span>
                      <p className="text-[11px] text-[#475569] leading-relaxed">
                        Hesabınıza giriş yapın, kayıtlı adresiniz otomatik doldurulsun.
                      </p>
                    </button>
                  </div>
                ) : isVerifiedMember ? (
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 flex items-center justify-between gap-3 text-xs">
                    <span className="inline-flex items-center gap-2 text-[#0F172A] font-medium min-w-0 truncate">
                      <UserCheck className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span className="truncate">
                        Üye oturumu açık ({user.email || user.displayName}) · Takip kodu da
                        oluşturulur
                      </span>
                    </span>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 text-xs text-[#475569] leading-relaxed">
                    E-posta adresiniz henüz doğrulanmadığı için siparişiniz{' '}
                    <strong className="text-[#0F172A]">üyeliksiz hızlı sipariş</strong> olarak
                    kaydedilecek ve size özel takip kodu verilecektir.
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
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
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
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] tabular-nums focus:outline-none focus:border-[#EA580C]"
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
                    className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C] resize-none"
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
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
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
                      className="w-full px-3 py-2.5 rounded-md text-sm bg-white border border-[#E2E8F0] tabular-nums focus:outline-none focus:border-[#EA580C]"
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
                            ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] ring-1 ring-[#EA580C]/30 font-semibold'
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

                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                    Sipariş Notu <span className="text-[#64748B] font-normal">(Opsiyonel)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Teslimat notu, hediye paketi isteği veya özel talep..."
                    className="w-full px-3 py-2 rounded-md text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C] resize-none"
                  />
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

            {/* Coupon Input */}
            <div className="space-y-2 border-b border-[#E2E8F0] pb-4">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#0F172A]">
                <Tag className="w-3.5 h-3.5 text-[#EA580C]" />
                İndirim Kuponu
              </label>
              {appliedCoupon && couponStillValid ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BBF7D0] bg-[#DCFCE7]/50 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-mono font-bold text-[#166534]">{appliedCoupon.code}</p>
                    <p className="text-[11px] text-[#166534]/80 truncate">{appliedCoupon.title}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setAppliedCoupon(null);
                      setCouponInput('');
                      setCouponError('');
                    }}
                    aria-label="Kuponu kaldır"
                    className="text-[#166534] hover:opacity-75 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="Kupon kodu"
                    maxLength={32}
                    className="flex-1 min-w-0 px-3 py-2 rounded-lg text-xs font-mono uppercase bg-[#F8FAFC] border border-[#E2E8F0] text-[#0F172A] focus:outline-none focus:bg-white focus:border-[#EA580C]"
                  />
                  <button
                    type="button"
                    disabled={couponLoading || !couponInput.trim()}
                    onClick={handleApplyCoupon}
                    className="px-3 py-2 rounded-lg text-xs font-semibold border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {couponLoading ? '...' : 'Uygula'}
                  </button>
                </div>
              )}
              {couponError && <p className="text-[11px] text-[#8C2F2F]">{couponError}</p>}
            </div>

            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between text-[#475569]">
                <span>Ara toplam</span>
                <span className="tabular-nums">{formatTRY(subtotal)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-[#16A34A] font-medium">
                  <span>Kupon indirimi</span>
                  <span className="tabular-nums">-{formatTRY(discountAmount)}</span>
                </div>
              )}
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
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setStep('checkout');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="btn-primary w-full py-3 text-sm"
                >
                  {user ? 'Siparişi Tamamla' : 'Üye Olmadan Siparişi Tamamla'}
                </button>
                {!user && (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="btn-secondary w-full py-2.5 text-xs"
                  >
                    Üye Girişi ile Devam Et
                  </button>
                )}
              </div>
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
                <KeyRound className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>Üye Olmadan Sipariş & Anlık Takip Kodu</span>
              </div>
              {step === 'checkout' && (
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#EA580C] shrink-0" />
                  <span>256-bit SSL Şifreli Güvenli Ödeme</span>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Snowflake className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>Soğuk Zincir Buz Akülü Gönderim</span>
              </div>
              <div className="flex items-center gap-2">
                <BadgeCheck className="w-4 h-4 text-[#EA580C] shrink-0" />
                <span>%100 Katkısız Yöresel Garanti</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
