import { useEffect, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import type { OrderItemRecord, OrderRecord, OrderStatus } from '../types';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import { ProductVisual } from './ProductVisual';

interface OrdersViewProps {
  user: User | null;
  isAdmin: boolean;
  onSignIn: () => Promise<void>;
  refreshKey: number;
}

const ORDER_STATUSES: OrderStatus[] = ['Hazırlanıyor', 'Kargoda', 'Teslim Edildi', 'İptal Edildi'];

export function OrdersView({ user, isAdmin, onSignIn, refreshKey }: OrdersViewProps) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [itemsByOrder, setItemsByOrder] = useState<Record<string, OrderItemRecord[]>>({});
  const [loadingItemsId, setLoadingItemsId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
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
              customerName: String(data.customerName),
              customerPhone: String(data.customerPhone),
              shippingAddress: String(data.shippingAddress),
              shippingCity: String(data.shippingCity),
              postalCode: String(data.postalCode),
              paymentMethod: data.paymentMethod,
              status: data.status as OrderStatus,
              subtotal: Number(data.subtotal) || 0,
              shippingFee: Number(data.shippingFee) || 0,
              total: Number(data.total) || 0,
              itemCount: Number(data.itemCount) || 1,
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

  async function handleStatusUpdate(orderId: string, nextStatus: OrderStatus) {
    setUpdatingId(orderId);
    try {
      await updateDoc(doc(db, 'orders', orderId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      setOrders((prev) =>
        prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o)),
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
    } finally {
      setUpdatingId(null);
    }
  }

  if (!user) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-16">
        <div className="max-w-md bg-[#FFFFFF] border border-[#E2E8F0] p-8 space-y-4">
          <h1 className="font-display text-3xl font-medium text-[#0F172A]">Siparişler</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Sipariş geçmişinizi görüntülemek ve teslimat durumunu takip etmek için Google hesabınızla giriş yapın.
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

  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-10 md:py-14 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#E2E8F0] pb-6">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-medium text-[#0F172A]">
            {isAdmin ? 'Tüm Siparişler' : 'Siparişlerim'}
          </h1>
          <p className="text-sm text-[#475569] mt-2">
            {isAdmin
              ? 'Müşteri siparişlerini inceleyebilir ve gönderim durumlarını güncelleyebilirsiniz.'
              : 'Geçmiş alışverişleriniz ve güncel kargo durumlarınız.'}
          </p>
        </div>
        <p className="text-xs text-[#475569] tabular-nums">{orders.length} kayıt</p>
      </div>

      {loading ? (
        <div className="py-12 flex items-center gap-2 text-sm text-[#475569]">
          <Loader2 className="w-4 h-4 animate-spin" />
          Siparişler yükleniyor...
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] p-10 text-center space-y-2">
          <p className="font-display text-xl text-[#0F172A]">Henüz sipariş bulunmuyor</p>
          <p className="text-sm text-[#475569]">
            Yöresel ürünlerimizden seçip sepeti onayladığınızda siparişleriniz burada listelenir.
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
              <div key={order.id} className="bg-[#FFFFFF] border border-[#E2E8F0]">
                <div className="p-5 md:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                      <span className="font-mono tabular-nums text-[#0F172A] font-medium">
                        {order.orderNumber}
                      </span>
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
                    <span className="text-xs font-medium text-[#1D4ED8]">{order.status}</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                      {formatTRY(order.total)}
                    </span>

                    {isAdmin ? (
                      <select
                        value={order.status}
                        disabled={updatingId === order.id}
                        onChange={(e) => handleStatusUpdate(order.id, e.target.value as OrderStatus)}
                        className="px-2.5 py-1.5 text-xs border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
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
                          onClick={() => handleStatusUpdate(order.id, 'İptal Edildi')}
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
                        <span className="text-[#0F172A] font-medium block mb-1">Teslimat Adresi</span>
                        <p>{order.shippingAddress}</p>
                        <p className="mt-0.5 tabular-nums">
                          {order.postalCode} {order.shippingCity} · {order.customerPhone}
                        </p>
                      </div>
                      <div className="md:text-right tabular-nums space-y-1">
                        <p>Ara Toplam: {formatTRY(order.subtotal)}</p>
                        <p>Kargo: {order.shippingFee === 0 ? 'Ücretsiz' : formatTRY(order.shippingFee)}</p>
                        <p className="text-[#0F172A] font-semibold">Genel Toplam: {formatTRY(order.total)}</p>
                      </div>
                    </div>

                    {loadingItemsId === order.id ? (
                      <div className="flex items-center gap-2 text-xs text-[#475569]">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Ürün kalemleri yükleniyor...
                      </div>
                    ) : (
                      <div className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
                        {orderItems.map((item) => (
                          <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3 min-w-0">
                              <ProductVisual
                                imageUrl={item.imageUrl}
                                svgVariant={item.svgVariant}
                                title={item.title}
                                category="Hediyelik Eşya"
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
    </section>
  );
}
