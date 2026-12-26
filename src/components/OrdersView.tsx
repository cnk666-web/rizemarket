import { useCallback, useEffect, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from '../lib/firestoreCompat';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Loader2,
  Package,
  PackageSearch,
  RefreshCw,
  Search,
  Truck,
  XCircle,
} from 'lucide-react';
import type {
  OrderItemRecord,
  OrderRecord,
  OrderStatus,
  OrderTrackingRecord,
  RecentTrackingEntry,
} from '../types';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isValidTrackingCodeFormat,
  loadRecentTrackingCodes,
  normalizeTrackingCode,
} from '../lib/orderTracking';
import { ExternalLink } from 'lucide-react';
import { isSafeHttpUrl } from '../lib/validation';
import { ProductVisual } from './ProductVisual';

interface OrdersViewProps {
  user: User | null;
  isAdmin: boolean;
  onSignIn: () => Promise<void>;
  refreshKey: number;
  initialTrackingCode?: string | null;
  onTrackingCodeChange?: (code: string | null) => void;
}

const ORDER_STATUSES: OrderStatus[] = ['Hazırlanıyor', 'Kargoda', 'Teslim Edildi', 'İptal Edildi'];

const TRACKING_STEPS: {
  status: Exclude<OrderStatus, 'İptal Edildi'>;
  label: string;
  description: string;
  icon: typeof Package;
}[] = [
  {
    status: 'Hazırlanıyor',
    label: 'Hazırlanıyor',
    description: 'Siparişiniz onaylandı, soğuk zincire uygun paketleniyor.',
    icon: Package,
  },
  {
    status: 'Kargoda',
    label: 'Kargoda',
    description: 'Paketiniz kargo firmasına teslim edildi, yola çıktı.',
    icon: Truck,
  },
  {
    status: 'Teslim Edildi',
    label: 'Teslim Edildi',
    description: 'Siparişiniz teslimat adresine ulaştırıldı.',
    icon: CheckCircle2,
  },
];

function getStatusStepIndex(status: OrderStatus): number {
  switch (status) {
    case 'Hazırlanıyor':
      return 0;
    case 'Kargoda':
      return 1;
    case 'Teslim Edildi':
      return 2;
    default:
      return -1;
  }
}

function getStatusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'Teslim Edildi':
      return 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0] dark:bg-[#16A34A]/15 dark:text-[#4ADE80] dark:border-[#16A34A]/35';
    case 'Kargoda':
      return 'bg-[#FFF7ED] text-[#C2410C] border-[#FED7AA] dark:bg-[#FB923C]/15 dark:text-[#FDBA74] dark:border-[#FB923C]/35';
    case 'İptal Edildi':
      return 'bg-[#FEF2F2] text-[#8C2F2F] border-[#FECACA] dark:bg-[#EF4444]/15 dark:text-[#FCA5A5] dark:border-[#EF4444]/35';
    default:
      return 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A] dark:bg-[#F59E0B]/15 dark:text-[#FCD34D] dark:border-[#F59E0B]/35';
  }
}

export function OrdersView({
  user,
  isAdmin,
  onSignIn,
  refreshKey,
  initialTrackingCode = null,
  onTrackingCodeChange,
}: OrdersViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [itemsByOrder, setItemsByOrder] = useState<Record<string, OrderItemRecord[]>>({});
  const [loadingItemsId, setLoadingItemsId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Guest / Tracking-code lookup state
  const [trackingInput, setTrackingInput] = useState(initialTrackingCode || '');
  const [trackedOrder, setTrackedOrder] = useState<OrderTrackingRecord | null>(null);
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingError, setTrackingError] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [recentCodes, setRecentCodes] = useState<RecentTrackingEntry[]>(() =>
    loadRecentTrackingCodes(),
  );

  const lookupTrackingCode = useCallback(
    async (rawCode: string) => {
      const normalized = normalizeTrackingCode(rawCode);
      setTrackingInput(normalized);
      setTrackingError('');

      if (!normalized) {
        setTrackingError('Lütfen sipariş takip kodunuzu girin (Örn: RZM-7K4M-9P2X).');
        setTrackedOrder(null);
        return;
      }

      if (!isValidTrackingCodeFormat(normalized)) {
        setTrackingError(
          'Geçersiz kod biçimi. Takip kodları RZM-XXXX-XXXX formatındadır (Örn: RZM-7K4M-9P2X).',
        );
        setTrackedOrder(null);
        return;
      }

      setTrackingLoading(true);
      try {
        const snap = await getDoc(doc(db, 'orderTracking', normalized));
        if (!snap.exists()) {
          setTrackedOrder(null);
          setTrackingError(
            'Bu takip koduna ait bir sipariş bulunamadı. Kodu doğru girdiğinizden emin olun.',
          );
          return;
        }
        const data = snap.data();
        const record: OrderTrackingRecord = {
          trackingCode: String(data.trackingCode || snap.id),
          orderNumber: String(data.orderNumber || ''),
          orderId: String(data.orderId || ''),
          isGuest: Boolean(data.isGuest),
          recipientLabel: String(data.recipientLabel || ''),
          shippingCity: String(data.shippingCity || ''),
          paymentMethod: data.paymentMethod,
          status: data.status as OrderStatus,
          subtotal: Number(data.subtotal) || 0,
          shippingFee: Number(data.shippingFee) || 0,
          discountAmount: Number(data.discountAmount) || 0,
          total: Number(data.total) || 0,
          itemCount: Number(data.itemCount) || 1,
          itemsSummary: Array.isArray(data.itemsSummary)
            ? data.itemsSummary.map((line) => String(line))
            : [],
          carrier: data.carrier ? String(data.carrier) : undefined,
          cargoTrackingNumber: data.cargoTrackingNumber ? String(data.cargoTrackingNumber) : undefined,
          cargoTrackingUrl: data.cargoTrackingUrl ? String(data.cargoTrackingUrl) : undefined,
          estimatedDelivery: data.estimatedDelivery ? String(data.estimatedDelivery) : undefined,
          cancelReason: data.cancelReason ? String(data.cancelReason) : undefined,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
        setTrackedOrder(record);
        onTrackingCodeChange?.(normalized);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `orderTracking/${normalized}`);
        } catch {
          setTrackingError('Sipariş durumu sorgulanırken bir hata oluştu. Lütfen tekrar deneyin.');
        }
      } finally {
        setTrackingLoading(false);
      }
    },
    [onTrackingCodeChange],
  );

  useEffect(() => {
    setRecentCodes(loadRecentTrackingCodes());
  }, [refreshKey]);

  useEffect(() => {
    if (initialTrackingCode) {
      const normalized = normalizeTrackingCode(initialTrackingCode);
      if (isValidTrackingCodeFormat(normalized)) {
        lookupTrackingCode(normalized);
      } else {
        setTrackingInput(initialTrackingCode);
      }
    }
  }, [initialTrackingCode, lookupTrackingCode]);

  useEffect(() => {
    if (!user || !user.emailVerified) {
      setOrders([]);
      return;
    }

    const uid = user.uid;
    async function loadOrders() {
      setLoading(true);
      try {
        const ordersCol = collection(db, 'orders');
        const q = isAdmin
          ? query(ordersCol, orderBy('createdAt', 'desc'), limit(50))
          : query(ordersCol, where('userId', '==', uid), orderBy('createdAt', 'desc'), limit(30));
        const snap = await getDocs(q);
        setOrders(
          snap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              orderNumber: String(data.orderNumber),
              userId: String(data.userId),
              isGuest: Boolean(data.isGuest),
              trackingCode: data.trackingCode ? String(data.trackingCode) : undefined,
              customerName: String(data.customerName),
              customerPhone: String(data.customerPhone),
              shippingAddress: String(data.shippingAddress),
              shippingCity: String(data.shippingCity),
              postalCode: String(data.postalCode),
              paymentMethod: data.paymentMethod,
              status: data.status as OrderStatus,
              subtotal: Number(data.subtotal) || 0,
              shippingFee: Number(data.shippingFee) || 0,
              discountAmount: Number(data.discountAmount) || 0,
              couponCode: data.couponCode ? String(data.couponCode) : undefined,
              total: Number(data.total) || 0,
              itemCount: Number(data.itemCount) || 1,
              customerNote: data.customerNote ? String(data.customerNote) : undefined,
              carrier: data.carrier ? String(data.carrier) : undefined,
              cargoTrackingNumber: data.cargoTrackingNumber ? String(data.cargoTrackingNumber) : undefined,
              cargoTrackingUrl: data.cargoTrackingUrl ? String(data.cargoTrackingUrl) : undefined,
              estimatedDelivery: data.estimatedDelivery ? String(data.estimatedDelivery) : undefined,
              cancelReason: data.cancelReason ? String(data.cancelReason) : undefined,
              createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
              updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
            };
          }),
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      } finally {
        setLoading(false);
      }
    }
    loadOrders();
  }, [user, isAdmin, refreshKey]);

  async function handleCopyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => {
        setCopiedCode((curr) => (curr === code ? null : curr));
      }, 2200);
    } catch {
      // ignore clipboard errors
    }
  }

  async function toggleExpand(orderId: string) {
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      return;
    }
    setExpandedOrderId(orderId);
    if (itemsByOrder[orderId]) return;

    setLoadingItemsId(orderId);
    try {
      const path = `orders/${orderId}/items`;
      const snap = await getDocs(query(collection(db, path), limit(50)));
      const loadedItems: OrderItemRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          orderId: String(data.orderId),
          productId: String(data.productId),
          title: String(data.title),
          variant: String(data.variant),
          category: data.category ? String(data.category) : undefined,
          quantity: Number(data.quantity) || 1,
          unitPrice: Number(data.unitPrice) || 0,
          imageUrl: String(data.imageUrl || ''),
          svgVariant: String(data.svgVariant || ''),
        };
      });
      setItemsByOrder((prev) => ({ ...prev, [orderId]: loadedItems }));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `orders/${orderId}/items`);
    } finally {
      setLoadingItemsId(null);
    }
  }

  async function handleStatusUpdate(order: OrderRecord, nextStatus: OrderStatus) {
    setUpdatingId(order.id);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: now,
      });
      if (order.trackingCode && isValidTrackingCodeFormat(order.trackingCode)) {
        batch.update(doc(db, 'orderTracking', order.trackingCode), {
          status: nextStatus,
          updatedAt: now,
        });
      }
      await batch.commit();

      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o)),
      );
      if (trackedOrder && trackedOrder.orderId === order.id) {
        setTrackedOrder((prev) => (prev ? { ...prev, status: nextStatus, updatedAt: new Date() } : prev));
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setUpdatingId(null);
    }
  }

  function handleTrackSubmit(e: React.FormEvent) {
    e.preventDefault();
    lookupTrackingCode(trackingInput);
  }

  const activeStepIndex = trackedOrder ? getStatusStepIndex(trackedOrder.status) : -1;

  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-10 md:py-14 space-y-10">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-medium text-[#0F172A]">
            {isAdmin ? 'Sipariş Takip ve Yönetimi' : 'Sipariş Takip & Siparişlerim'}
          </h1>
          <p className="text-sm text-[#475569] mt-2">
            Üye olmadan oluşturduğunuz siparişlerin durumunu takip kodunuzla sorgulayabilir veya
            üye hesabınızla geçmiş siparişlerinizi görebilirsiniz.
          </p>
        </div>
      </div>

      {/* Order Tracking by Code Card (Always visible for guests & members) */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#EA580C]">
              <PackageSearch className="w-4 h-4" />
              Üyeliksiz Sipariş Sorgulama
            </div>
            <h2 className="font-display text-xl md:text-2xl font-semibold text-[#0F172A]">
              Takip Kodu ile Sipariş Durumunu Öğren
            </h2>
            <p className="text-xs text-[#475569]">
              Satın alma sonunda verilen <strong>RZM-XXXX-XXXX</strong> formatındaki kodu girerek
              siparişinizin aşamasını anlık görüntüleyin.
            </p>
          </div>
        </div>

        <form onSubmit={handleTrackSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <KeyRound className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={trackingInput}
              onChange={(e) => setTrackingInput(e.target.value.toUpperCase())}
              placeholder="Takip kodunuzu girin (Örn: RZM-7K4M-9P2X)"
              aria-label="Sipariş takip kodu"
              maxLength={20}
              className="w-full pl-10 pr-4 py-3 rounded-xl text-sm font-mono tracking-wider uppercase bg-[#F8FAFC] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
            />
          </div>
          <button
            type="submit"
            disabled={trackingLoading}
            className="btn-primary px-6 py-3 text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {trackingLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            Siparişi Sorgula
          </button>
        </form>

        {/* Recent guest tracking codes saved on this browser */}
        {recentCodes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#64748B]">Bu tarayıcıdaki son kodlarınız:</span>
            {recentCodes.map((entry) => {
              const isSelected = trackedOrder?.trackingCode === entry.trackingCode;
              return (
                <button
                  key={entry.trackingCode}
                  type="button"
                  onClick={() => lookupTrackingCode(entry.trackingCode)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono text-xs border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] font-semibold'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#FED7AA] hover:text-[#EA580C]'
                  }`}
                >
                  <span>{entry.trackingCode}</span>
                  <span className="text-[11px] font-sans text-[#64748B] tabular-nums">
                    ({formatTRY(entry.total)})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {trackingError && (
          <div className="rounded-lg border border-[#FECACA] dark:border-[#EF4444]/35 bg-[#FEF2F2] dark:bg-[#EF4444]/15 px-4 py-3 text-xs text-[#8C2F2F]">
            {trackingError}
          </div>
        )}

        {/* Tracked Order Result */}
        {trackedOrder && (
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 md:p-6 space-y-6">
            {/* Result top bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold tracking-wider text-[#0F172A]">
                    {trackedOrder.trackingCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyCode(trackedOrder.trackingCode)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-[11px] text-[#475569] hover:text-[#EA580C] cursor-pointer"
                  >
                    {copiedCode === trackedOrder.trackingCode ? (
                      <>
                        <Check className="w-3 h-3 text-[#16A34A]" />
                        <span className="text-[#16A34A]">Kopyalandı</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Kopyala</span>
                      </>
                    )}
                  </button>
                  <span className="text-xs text-[#64748B]">·</span>
                  <span className="font-mono text-xs text-[#475569]">
                    Sipariş No: {trackedOrder.orderNumber}
                  </span>
                  {trackedOrder.isGuest && (
                    <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569]">
                      Üyeliksiz Sipariş
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#64748B]">
                  Oluşturulma:{' '}
                  {trackedOrder.createdAt
                    ? new Intl.DateTimeFormat('tr-TR', {
                        day: '2-digit',
                        month: 'long',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(trackedOrder.createdAt)
                    : 'Az önce'}
                  {trackedOrder.updatedAt && (
                    <>
                      {' · '}Son güncelleme:{' '}
                      {new Intl.DateTimeFormat('tr-TR', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(trackedOrder.updatedAt)}
                    </>
                  )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-lg text-xs font-semibold border ${getStatusBadgeClass(trackedOrder.status)}`}
                >
                  {trackedOrder.status}
                </span>
                <button
                  type="button"
                  disabled={trackingLoading}
                  onClick={() => lookupTrackingCode(trackedOrder.trackingCode)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#CBD5E1] hover:text-[#0F172A] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${trackingLoading ? 'animate-spin' : ''}`} />
                  Durumu Yenile
                </button>
              </div>
            </div>

            {/* Visual Status Timeline */}
            {trackedOrder.status === 'İptal Edildi' ? (
              <div className="rounded-xl border border-[#FECACA] dark:border-[#EF4444]/35 bg-[#FEF2F2] dark:bg-[#EF4444]/15 p-4 flex items-start gap-3">
                <XCircle className="w-5 h-5 text-[#8C2F2F] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#8C2F2F]">Bu sipariş iptal edildi</p>
                  {trackedOrder.cancelReason ? (
                    <p className="text-xs text-[#475569]">İptal nedeni: {trackedOrder.cancelReason}</p>
                  ) : (
                    <p className="text-xs text-[#475569]">
                      Siparişiniz iptal statüsündedir. Sorularınız için mağaza yönetimiyle iletişime
                      geçebilirsiniz.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {TRACKING_STEPS.map((stage, idx) => {
                  const StageIcon = stage.icon;
                  const isCompleted = activeStepIndex > idx;
                  const isCurrent = activeStepIndex === idx;
                  return (
                    <div
                      key={stage.status}
                      className={`rounded-xl border p-4 transition-colors ${
                        isCurrent
                          ? 'border-[#EA580C] bg-[#FFF7ED]'
                          : isCompleted
                            ? 'border-[#BBF7D0] dark:border-[#16A34A]/35 bg-[#FFFFFF]'
                            : 'border-[#E2E8F0] bg-[#FFFFFF] opacity-70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            isCurrent
                              ? 'bg-[#EA580C] text-white'
                              : isCompleted
                                ? 'bg-[#16A34A] text-white'
                                : 'bg-[#F1F5F9] text-[#64748B]'
                          }`}
                        >
                          {isCompleted ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <StageIcon className="w-4 h-4" />
                          )}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            isCurrent
                              ? 'text-[#EA580C]'
                              : isCompleted
                                ? 'text-[#16A34A]'
                                : 'text-[#64748B]'
                          }`}
                        >
                          {isCurrent
                            ? 'Güncel Aşama'
                            : isCompleted
                              ? 'Tamamlandı'
                              : `${idx + 1}. Aşama`}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#0F172A]">{stage.label}</p>
                      <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                        {stage.description}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Info Summary Grid */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5">
                <p className="text-[#64748B]">Alıcı</p>
                <p className="font-semibold text-[#0F172A] mt-1">{trackedOrder.recipientLabel}</p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5">
                <p className="text-[#64748B]">Teslimat Şehri</p>
                <p className="font-semibold text-[#0F172A] mt-1">{trackedOrder.shippingCity}</p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5">
                <p className="text-[#64748B]">Ödeme Yöntemi</p>
                <p className="font-semibold text-[#0F172A] mt-1">{trackedOrder.paymentMethod}</p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3.5">
                <p className="text-[#64748B]">Toplam ({trackedOrder.itemCount} parça)</p>
                <p className="font-mono font-semibold text-[#0F172A] mt-1 tabular-nums">
                  {formatTRY(trackedOrder.total)}
                </p>
              </div>
            </div>

            {(trackedOrder.carrier ||
              trackedOrder.cargoTrackingNumber ||
              trackedOrder.estimatedDelivery) && (
              <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#0F172A]">
                  {trackedOrder.carrier && (
                    <span>
                      Kargo Firması: <strong>{trackedOrder.carrier}</strong>
                    </span>
                  )}
                  {trackedOrder.cargoTrackingNumber && (
                    <span className="font-mono">
                      Takip No: <strong>{trackedOrder.cargoTrackingNumber}</strong>
                    </span>
                  )}
                  {trackedOrder.estimatedDelivery && (
                    <span>
                      Tahmini Teslim: <strong>{trackedOrder.estimatedDelivery}</strong>
                    </span>
                  )}
                </div>
                {trackedOrder.cargoTrackingUrl && isSafeHttpUrl(trackedOrder.cargoTrackingUrl) && (
                  <a
                    href={trackedOrder.cargoTrackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EA580C] text-white font-semibold hover:brightness-105"
                  >
                    Kargoyu Takip Et
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}

            {/* Ordered Items & Price Summary */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 pt-2 border-t border-[#E2E8F0] text-xs">
              <div className="md:col-span-8 space-y-2">
                <p className="font-semibold text-[#0F172A]">Sipariş İçeriği</p>
                <ul className="space-y-1.5 text-[#475569]">
                  {trackedOrder.itemsSummary.map((line, idx) => (
                    <li
                      key={`${idx}-${line}`}
                      className="flex items-center gap-2 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg px-3 py-2"
                    >
                      <Package className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                      <span className="text-[#0F172A]">{line}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="md:col-span-4 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-2 self-start tabular-nums">
                <p className="font-semibold text-[#0F172A]">Tutar Özeti</p>
                <div className="flex justify-between text-[#475569]">
                  <span>Ara Toplam</span>
                  <span>{formatTRY(trackedOrder.subtotal)}</span>
                </div>
                {Boolean(trackedOrder.discountAmount && trackedOrder.discountAmount > 0) && (
                  <div className="flex justify-between text-[#16A34A]">
                    <span>İndirim</span>
                    <span>-{formatTRY(trackedOrder.discountAmount!)}</span>
                  </div>
                )}
                <div className="flex justify-between text-[#475569]">
                  <span>Kargo</span>
                  <span>
                    {trackedOrder.shippingFee === 0
                      ? 'Ücretsiz'
                      : formatTRY(trackedOrder.shippingFee)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-[#0F172A] pt-2 border-t border-[#E2E8F0]">
                  <span>Genel Toplam</span>
                  <span>{formatTRY(trackedOrder.total)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Member / Admin Orders List */}
      {!user ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-6 md:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#0F172A]">
              Üye Sipariş Geçmişi
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed max-w-xl">
              Hesabınızla verdiğiniz tüm geçmiş siparişleri tek listede görüntülemek ve yönetmek
              için giriş yapabilirsiniz.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignIn}
            className="btn-secondary px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
          >
            Giriş Yap / Üye Ol
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-medium text-[#0F172A]">
                {isAdmin ? 'Tüm Siparişler' : 'Hesabımdaki Siparişler'}
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                {isAdmin
                  ? 'Üye ve üyeliksiz tüm müşteri siparişlerinin durumlarını güncelleyebilirsiniz.'
                  : 'Hesabınızla oluşturduğunuz sipariş geçmişi.'}
              </p>
            </div>
            <p className="text-xs text-[#475569] tabular-nums">{orders.length} kayıt</p>
          </div>

          {loading ? (
            <div className="py-10 flex items-center gap-2 text-sm text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin" />
              Siparişler yükleniyor...
            </div>
          ) : orders.length === 0 ? (
            <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-10 text-center space-y-2">
              <p className="font-display text-xl text-[#0F172A]">Henüz üye siparişi bulunmuyor</p>
              <p className="text-sm text-[#475569]">
                Üyeliksiz siparişleriniz için yukarıdaki takip kodu sorgulama alanını
                kullanabilirsiniz.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {orders.map((order) => {
                const expanded = expandedOrderId === order.id;
                const orderItems = itemsByOrder[order.id] || [];
                const dateLabel = order.createdAt
                  ? new Intl.DateTimeFormat('tr-TR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(order.createdAt)
                  : '—';

                return (
                  <div
                    key={order.id}
                    className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl overflow-hidden"
                  >
                    <div className="p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                          <span className="font-mono tabular-nums text-[#0F172A] font-medium">
                            {order.orderNumber}
                          </span>
                          {order.trackingCode && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => lookupTrackingCode(order.trackingCode!)}
                                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#EA580C] hover:underline cursor-pointer"
                                title="Takip ekranında aç"
                              >
                                <KeyRound className="w-3 h-3" />
                                {order.trackingCode}
                              </button>
                            </>
                          )}
                          {order.isGuest && (
                            <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[10px] font-medium text-[#475569]">
                              Üyeliksiz
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{dateLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span>{order.paymentMethod}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{order.itemCount} parça</span>
                        </div>
                        <p className="text-sm font-medium text-[#0F172A]">
                          {order.customerName} — {order.shippingCity}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <span className="text-xs font-medium text-[#EA580C]">{order.status}</span>
                        <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                          {formatTRY(order.total)}
                        </span>

                        {isAdmin ? (
                          <select
                            value={order.status}
                            disabled={updatingId === order.id}
                            onChange={(e) =>
                              handleStatusUpdate(order, e.target.value as OrderStatus)
                            }
                            className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
                          >
                            {ORDER_STATUSES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        ) : (
                          order.status === 'Hazırlanıyor' && (
                            <button
                              type="button"
                              disabled={updatingId === order.id}
                              onClick={() => handleStatusUpdate(order, 'İptal Edildi')}
                              className="text-xs text-[#8C2F2F] hover:underline cursor-pointer"
                            >
                              İptal Et
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() => toggleExpand(order.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
                        >
                          Detay
                          {expanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="px-5 md:px-6 pb-6 pt-4 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#475569]">
                          <div>
                            <span className="text-[#0F172A] font-medium block mb-1">
                              Teslimat Adresi
                            </span>
                            <p>{order.shippingAddress}</p>
                            <p className="mt-0.5 tabular-nums">
                              {order.postalCode} {order.shippingCity} · {order.customerPhone}
                            </p>
                          </div>
                          <div className="md:text-right tabular-nums space-y-1">
                            <p>Ara Toplam: {formatTRY(order.subtotal)}</p>
                            {Boolean(order.discountAmount && order.discountAmount > 0) && (
                              <p className="text-[#16A34A]">
                                İndirim{order.couponCode ? ` (${order.couponCode})` : ''}: -
                                {formatTRY(order.discountAmount!)}
                              </p>
                            )}
                            <p>
                              Kargo:{' '}
                              {order.shippingFee === 0 ? 'Ücretsiz' : formatTRY(order.shippingFee)}
                            </p>
                            <p className="text-[#0F172A] font-semibold">
                              Genel Toplam: {formatTRY(order.total)}
                            </p>
                          </div>
                        </div>

                        {(order.carrier ||
                          order.cargoTrackingNumber ||
                          order.estimatedDelivery ||
                          order.cancelReason) && (
                          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              {order.carrier && (
                                <span>
                                  Kargo: <strong className="text-[#0F172A]">{order.carrier}</strong>
                                </span>
                              )}
                              {order.cargoTrackingNumber && (
                                <span className="font-mono">
                                  Takip No:{' '}
                                  <strong className="text-[#0F172A]">
                                    {order.cargoTrackingNumber}
                                  </strong>
                                </span>
                              )}
                              {order.estimatedDelivery && (
                                <span>
                                  Tahmini Teslim:{' '}
                                  <strong className="text-[#0F172A]">
                                    {order.estimatedDelivery}
                                  </strong>
                                </span>
                              )}
                              {order.cancelReason && (
                                <span className="text-[#8C2F2F]">
                                  İptal Nedeni: <strong>{order.cancelReason}</strong>
                                </span>
                              )}
                            </div>
                            {order.cargoTrackingUrl && isSafeHttpUrl(order.cargoTrackingUrl) && (
                              <a
                                href={order.cargoTrackingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#EA580C] hover:underline"
                              >
                                Kargoyu Takip Et
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}

                        {loadingItemsId === order.id ? (
                          <div className="flex items-center gap-2 text-xs text-[#475569]">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Ürün kalemleri yükleniyor...
                          </div>
                        ) : (
                          <div className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
                            {orderItems.map((item) => (
                              <div
                                key={item.id}
                                className="py-3 flex items-center justify-between gap-4"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <ProductVisual
                                    imageUrl={item.imageUrl}
                                    svgVariant={item.svgVariant}
                                    title={item.title}
                                    category={item.category || 'Hediyelik Eşya'}
                                    className="w-12 h-12 shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium text-[#0F172A] truncate">
                                      {item.title}
                                    </p>
                                    <p className="text-[11px] text-[#475569]">
                                      {item.variant} · {item.quantity} adet
                                    </p>
                                  </div>
                                </div>
                                <span className="font-mono text-xs tabular-nums text-[#0F172A]">
                                  {formatTRY(item.unitPrice * item.quantity)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
