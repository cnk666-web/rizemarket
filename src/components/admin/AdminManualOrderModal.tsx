import { useMemo, useState, type FormEvent } from 'react';
import type { User } from '../../lib/authClient';
import { doc, increment, serverTimestamp, writeBatch } from '../../lib/firestoreCompat';
import { AlertCircle, Loader2, Plus, Trash2, X } from 'lucide-react';
import type {
  InvoiceType,
  OrderSource,
  PaymentMethod,
  PaymentStatus,
  Product,
  StoreSettings,
} from '../../types';
import { db, formatTRY } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { queueStockMovementInBatch } from '../../lib/stockLedger';
import {
  buildItemsSummary,
  generateTrackingCode,
  maskRecipientName,
} from '../../lib/orderTracking';
import {
  INVOICE_TYPES,
  ORDER_SOURCES,
  PAYMENT_STATUSES,
  sanitizeSlugId,
  validateOrderForm,
} from '../../lib/validation';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../../data/seedCatalog';
import {
  getProductPriceRange,
  getProductVariantOptions,
  getVariantOption,
} from '../../lib/productVariants';

interface AdminManualOrderModalProps {
  user: User;
  products: Product[];
  storeSettings?: StoreSettings;
  onClose: () => void;
  onCreated: (orderNumber: string) => Promise<void>;
}

interface DraftLineItem {
  productId: string;
  variant: string;
  quantity: number;
  unitPrice: number;
}

export function AdminManualOrderModal({
  user,
  products,
  storeSettings,
  onClose,
  onCreated,
}: AdminManualOrderModalProps) {
  const firestoreProducts = useMemo(
    () => products.filter((p) => p.fromFirestore && p.active),
    [products],
  );

  const [source, setSource] = useState<OrderSource>('whatsapp');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [shippingCity, setShippingCity] = useState('İstanbul');
  const [postalCode, setPostalCode] = useState('34000');
  const [shippingAddress, setShippingAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Kapıda Ödeme');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Ödeme Bekliyor');
  const [invoiceType, setInvoiceType] = useState<InvoiceType>('Bireysel');
  const [invoiceTitle, setInvoiceTitle] = useState('');
  const [invoiceTaxNumber, setInvoiceTaxNumber] = useState('');
  const [invoiceTaxOffice, setInvoiceTaxOffice] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [deductStockNow, setDeductStockNow] = useState(true);
  const [discountAmount, setDiscountAmount] = useState(0);
  const [customShippingFee, setCustomShippingFee] = useState<string>('');

  const [selectedProductId, setSelectedProductId] = useState<string>(
    firestoreProducts[0]?.id || '',
  );
  const [selectedQty, setSelectedQty] = useState(1);
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeProduct = useMemo(
    () => firestoreProducts.find((p) => p.id === selectedProductId) || null,
    [firestoreProducts, selectedProductId],
  );

  const [selectedVariant, setSelectedVariant] = useState<string>('');

  const activeVariantOptions = useMemo(
    () => (activeProduct ? getProductVariantOptions(activeProduct) : []),
    [activeProduct],
  );

  const resolvedVariant =
    selectedVariant && activeVariantOptions.some((opt) => opt.label === selectedVariant)
      ? selectedVariant
      : activeVariantOptions[0]?.label || 'Standart';

  const resolvedUnitPrice = useMemo(() => {
    if (!activeProduct) return 0;
    return getVariantOption(activeProduct, resolvedVariant).price;
  }, [activeProduct, resolvedVariant]);

  const subtotal = useMemo(
    () => Math.round(lineItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0)),
    [lineItems],
  );

  const freeThreshold = storeSettings?.freeShippingThreshold ?? FREE_SHIPPING_THRESHOLD;
  const standardFee = storeSettings?.standardShippingFee ?? STANDARD_SHIPPING_FEE;
  const autoShippingFee = subtotal === 0 || subtotal >= freeThreshold ? 0 : standardFee;
  const shippingFee =
    customShippingFee.trim() !== ''
      ? Math.max(0, Math.round(Number(customShippingFee) || 0))
      : autoShippingFee;
  const cleanDiscount = Math.max(0, Math.min(subtotal, Math.round(Number(discountAmount) || 0)));
  const total = Math.max(0, subtotal + shippingFee - cleanDiscount);
  const totalItemCount = lineItems.reduce((sum, i) => sum + i.quantity, 0);

  function handleAddLineItem() {
    if (!activeProduct) return;
    const qty = Math.max(1, Math.min(50, Math.round(selectedQty)));
    setLineItems((prev) => {
      const idx = prev.findIndex(
        (item) => item.productId === activeProduct.id && item.variant === resolvedVariant,
      );
      if (idx !== -1) {
        const copy = [...prev];
        copy[idx] = {
          ...copy[idx],
          quantity: Math.min(50, copy[idx].quantity + qty),
          unitPrice: resolvedUnitPrice,
        };
        return copy;
      }
      return [
        ...prev,
        {
          productId: activeProduct.id,
          variant: resolvedVariant,
          quantity: qty,
          unitPrice: resolvedUnitPrice,
        },
      ];
    });
    setSelectedQty(1);
    setErrorMsg('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    if (lineItems.length === 0) {
      setErrorMsg('Lütfen siparişe en az 1 ürün ekleyin.');
      return;
    }

    const formErr = validateOrderForm({
      customerName,
      customerPhone,
      shippingAddress,
      shippingCity,
      postalCode,
    });
    if (formErr) {
      setErrorMsg(formErr);
      return;
    }

    setSubmitting(true);
    try {
      const orderNumber = `KCKR-${Math.floor(100000 + Math.random() * 900000)}`;
      const trackingCode = generateTrackingCode();
      const orderId = sanitizeSlugId(`ord-${Date.now()}-${Math.floor(Math.random() * 999)}`, 'ord');
      const nowIso = new Date().toISOString();
      const nowTs = serverTimestamp();

      const resolvedItems = lineItems
        .map((line) => {
          const prod = products.find((p) => p.id === line.productId);
          if (!prod) return null;
          return {
            ...line,
            title: prod.title,
            category: prod.category,
            imageUrl: prod.imageUrl,
            svgVariant: prod.svgVariant,
            sku: prod.sku,
            currentStock: prod.stock,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      const itemsSummary = buildItemsSummary(
        resolvedItems.map((i) => ({
          productId: i.productId,
          title: i.title,
          category: i.category,
          variant: i.variant,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          imageUrl: i.imageUrl,
          svgVariant: i.svgVariant,
          maxStock: i.currentStock,
        })),
      );

      const batch = writeBatch(db);
      const orderRef = doc(db, 'orders', orderId);
      const trackingRef = doc(db, 'orderTracking', trackingCode);

      const sourceLabel =
        ORDER_SOURCES.find((s) => s.value === source)?.label || 'Manuel Giriş';

      batch.set(orderRef, {
        orderNumber,
        userId: 'guest',
        isGuest: true,
        trackingCode,
        customerName: customerName.trim().slice(0, 120),
        customerPhone: customerPhone.trim().slice(0, 30),
        shippingAddress: shippingAddress.trim().slice(0, 300),
        shippingCity: shippingCity.trim().slice(0, 60),
        postalCode: postalCode.trim().slice(0, 16),
        paymentMethod,
        paymentStatus,
        status: 'Hazırlanıyor',
        returnStatus: 'Yok',
        invoiceType,
        ...(invoiceType === 'Kurumsal' && invoiceTitle.trim()
          ? { invoiceTitle: invoiceTitle.trim().slice(0, 160) }
          : {}),
        ...(invoiceType === 'Kurumsal' && invoiceTaxNumber.trim()
          ? { invoiceTaxNumber: invoiceTaxNumber.trim().slice(0, 20) }
          : {}),
        ...(invoiceType === 'Kurumsal' && invoiceTaxOffice.trim()
          ? { invoiceTaxOffice: invoiceTaxOffice.trim().slice(0, 80) }
          : {}),
        source,
        statusHistory: [
          {
            status: 'Hazırlanıyor',
            note: `${sourceLabel} üzerinden manuel sipariş oluşturuldu`,
            at: nowIso,
            actor: (user.email || 'admin').slice(0, 120),
          },
        ],
        subtotal,
        shippingFee,
        ...(cleanDiscount > 0 ? { discountAmount: cleanDiscount } : {}),
        total,
        itemCount: totalItemCount,
        ...(adminNote.trim() ? { adminNote: adminNote.trim().slice(0, 500) } : {}),
        stockAdjusted: deductStockNow,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      batch.set(trackingRef, {
        trackingCode,
        orderNumber,
        orderId,
        isGuest: true,
        recipientLabel: maskRecipientName(customerName),
        shippingCity: shippingCity.trim().slice(0, 60),
        paymentMethod,
        status: 'Hazırlanıyor',
        subtotal,
        shippingFee,
        ...(cleanDiscount > 0 ? { discountAmount: cleanDiscount } : {}),
        total,
        itemCount: totalItemCount,
        itemsSummary,
        createdAt: nowTs,
        updatedAt: nowTs,
      });

      resolvedItems.forEach((item, index) => {
        const itemId = sanitizeSlugId(`item-${index}-${item.productId}`, `item-${index}`);
        batch.set(doc(db, 'orders', orderId, 'items', itemId), {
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

        if (deductStockNow) {
          const nextStock = Math.max(0, item.currentStock - item.quantity);
          batch.update(doc(db, 'products', item.productId), {
            stock: increment(-Math.min(item.currentStock, item.quantity)),
            updatedAt: nowTs,
          });
          queueStockMovementInBatch(
            batch,
            user,
            {
              productId: item.productId,
              sku: item.sku,
              productTitle: item.title,
              previousStock: item.currentStock,
              nextStock,
              reason: 'Sipariş Düşümü',
              referenceCode: orderNumber,
            },
            index,
          );
        }
      });

      await batch.commit();

      await logAdminAction(user, {
        action: 'manual_order_created',
        targetType: 'order',
        targetId: orderId,
        summary: `Manuel sipariş oluşturuldu (${sourceLabel}): ${orderNumber} · ${formatTRY(total)}`,
      });

      await onCreated(orderNumber);
      onClose();
    } catch {
      setErrorMsg(
        'Manuel sipariş kaydedilemedi. Ürünlerin veritabanında kayıtlı olduğunu ve alanları kontrol edin.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const inputClass =
    'w-full h-9 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Manuel Sipariş Oluştur"
    >
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0]">
          <div>
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Manuel / Telefon / WhatsApp Siparişi Oluştur
            </h3>
            <p className="text-[11px] text-[#64748B]">
              Sipariş, takip kodu ve stok hareketi tek işlemde kaydedilir
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-[#8C2F2F]/40 bg-[#FFFFFF] px-3.5 py-2.5 text-xs text-[#8C2F2F]">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {firestoreProducts.length === 0 && (
            <div className="rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-3.5 py-2.5 text-xs text-[#9A3412]">
              Manuel sipariş oluşturmak için önce Sistem &amp; Katalog bölümünden ürünlerin
              veritabanına aktarılmış olması gerekir.
            </div>
          )}

          {/* Product Picker */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
            <p className="text-xs font-semibold text-[#0F172A]">1. Sipariş Kalemleri</p>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <select
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value);
                  setSelectedVariant('');
                }}
                className={`${inputClass} sm:col-span-5 cursor-pointer`}
              >
                {firestoreProducts.map((p) => {
                  const range = getProductPriceRange(p);
                  const priceLabel = range.hasRange
                    ? `${formatTRY(range.min)} – ${formatTRY(range.max)}`
                    : formatTRY(range.min);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.title} ({priceLabel} · Stok: {p.stock})
                    </option>
                  );
                })}
              </select>
              <select
                value={resolvedVariant}
                onChange={(e) => setSelectedVariant(e.target.value)}
                className={`${inputClass} sm:col-span-3 cursor-pointer`}
              >
                {(activeVariantOptions.length > 0
                  ? activeVariantOptions
                  : [{ label: 'Standart', price: activeProduct?.price || 0, stock: activeProduct?.stock || 0 }]
                ).map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    {opt.label} — {formatTRY(opt.price)}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                max={50}
                value={selectedQty}
                onChange={(e) => setSelectedQty(Math.max(1, Number(e.target.value) || 1))}
                className={`${inputClass} sm:col-span-2 font-mono tabular-nums`}
              />
              <button
                type="button"
                disabled={!activeProduct}
                onClick={handleAddLineItem}
                className="btn-primary h-9 px-3 text-xs inline-flex items-center justify-center gap-1 sm:col-span-2 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Ekle
              </button>
            </div>

            {lineItems.length > 0 && (
              <div className="border border-[#E2E8F0] rounded-lg bg-[#FFFFFF] divide-y divide-[#E2E8F0]">
                {lineItems.map((item, idx) => {
                  const prod = products.find((p) => p.id === item.productId);
                  return (
                    <div
                      key={`${item.productId}-${item.variant}-${idx}`}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#0F172A] truncate">
                          {prod?.title || item.productId}
                        </p>
                        <p className="text-[11px] text-[#64748B] tabular-nums">
                          {item.variant} · {item.quantity} × {formatTRY(item.unitPrice)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono font-semibold tabular-nums text-[#0F172A]">
                          {formatTRY(item.unitPrice * item.quantity)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setLineItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Kalemi kaldır"
                          className="text-[#64748B] hover:text-[#8C2F2F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Customer & Shipping */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#0F172A]">2. Müşteri ve Teslimat</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Sipariş Kanalı
                </label>
                <select
                  value={source}
                  onChange={(e) => setSource(e.target.value as OrderSource)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {ORDER_SOURCES.filter((s) => s.value !== 'web').map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Ad Soyad
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Ayşe Demir"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Telefon
                </label>
                <input
                  type="tel"
                  required
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="05XX XXX XX XX"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Açık Adres
                </label>
                <input
                  type="text"
                  required
                  value={shippingAddress}
                  onChange={(e) => setShippingAddress(e.target.value)}
                  placeholder="Mahalle, cadde, bina ve daire"
                  className={inputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    Şehir
                  </label>
                  <input
                    type="text"
                    required
                    value={shippingCity}
                    onChange={(e) => setShippingCity(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    Posta Kodu
                  </label>
                  <input
                    type="text"
                    required
                    value={postalCode}
                    onChange={(e) => setPostalCode(e.target.value)}
                    className={`${inputClass} font-mono tabular-nums`}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Payment & Invoice */}
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#0F172A]">3. Ödeme ve Fatura</p>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Ödeme Yöntemi
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className={`${inputClass} cursor-pointer`}
                >
                  <option value="Kapıda Ödeme">Kapıda Ödeme</option>
                  <option value="Kredi Kartı">Kredi Kartı</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Tahsilat Durumu
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {PAYMENT_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  İndirim (₺)
                </label>
                <input
                  type="number"
                  min={0}
                  max={subtotal}
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Number(e.target.value) || 0)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Kargo (boş = oto: {formatTRY(autoShippingFee)})
                </label>
                <input
                  type="number"
                  min={0}
                  value={customShippingFee}
                  onChange={(e) => setCustomShippingFee(e.target.value)}
                  placeholder={String(autoShippingFee)}
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Fatura Tipi
                </label>
                <select
                  value={invoiceType}
                  onChange={(e) => setInvoiceType(e.target.value as InvoiceType)}
                  className={`${inputClass} cursor-pointer`}
                >
                  {INVOICE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              {invoiceType === 'Kurumsal' ? (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">
                      Firma Unvanı
                    </label>
                    <input
                      type="text"
                      value={invoiceTitle}
                      onChange={(e) => setInvoiceTitle(e.target.value)}
                      placeholder="Örn: Kaçkar Gıda Ltd."
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">
                      Vergi No
                    </label>
                    <input
                      type="text"
                      value={invoiceTaxNumber}
                      onChange={(e) => setInvoiceTaxNumber(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">
                      Vergi Dairesi
                    </label>
                    <input
                      type="text"
                      value={invoiceTaxOffice}
                      onChange={(e) => setInvoiceTaxOffice(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </>
              ) : (
                <div className="sm:col-span-3">
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    Yönetici Notu (isteğe bağlı)
                  </label>
                  <input
                    type="text"
                    value={adminNote}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Örn: WhatsApp üzerinden onaylandı, hediye paketi istendi"
                    className={inputClass}
                  />
                </div>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#334155] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={deductStockNow}
                onChange={(e) => setDeductStockNow(e.target.checked)}
                className="accent-[#EA580C]"
              />
              Sipariş kaydıyla birlikte ürün stoklarını hemen düş ve stok hareketi oluştur
            </label>
          </div>
        </form>

        <div className="px-5 py-3.5 border-t border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#475569] font-mono tabular-nums">
            Ara Toplam: {formatTRY(subtotal)} · Kargo: {formatTRY(shippingFee)}
            {cleanDiscount > 0 ? ` · İndirim: -${formatTRY(cleanDiscount)}` : ''} ·{' '}
            <strong className="text-[#0F172A]">Toplam: {formatTRY(total)}</strong>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary h-9 px-4 text-xs"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={submitting || lineItems.length === 0}
              onClick={(e) => void handleSubmit(e as unknown as FormEvent)}
              className="btn-primary h-9 px-5 text-xs inline-flex items-center gap-1.5"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Siparişi Oluştur
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
