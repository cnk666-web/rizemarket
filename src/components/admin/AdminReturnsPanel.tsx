import { useMemo, useState } from 'react';
import type { User } from '../../lib/authClient';
import { doc, increment, serverTimestamp, writeBatch } from '../../lib/firestoreCompat';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type {
  OrderItemRecord,
  OrderRecord,
  PaymentStatus,
  Product,
  ReturnStatus,
} from '../../types';
import { db, formatTRY } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { queueStockMovementInBatch } from '../../lib/stockLedger';
import { RETURN_STATUSES } from '../../lib/validation';

interface AdminReturnsPanelProps {
  user: User;
  orders: OrderRecord[];
  products: Product[];
  ensureOrderItemsLoaded: (orderId: string) => Promise<OrderItemRecord[]>;
  onOrdersUpdated: (updater: (prev: OrderRecord[]) => OrderRecord[]) => void;
  onCatalogChanged: () => Promise<void>;
}

const ACTIVE_RETURN_STATES: ReturnStatus[] = [
  'İade Talep Edildi',
  'İnceleniyor',
  'İade Onaylandı',
];

function getReturnStatusColor(status: ReturnStatus): string {
  switch (status) {
    case 'İade Tamamlandı':
      return 'text-[#16A34A]';
    case 'İade Onaylandı':
      return 'text-[#EA580C]';
    case 'Reddedildi':
      return 'text-[#8C2F2F]';
    case 'İade Talep Edildi':
    case 'İnceleniyor':
      return 'text-[#D97706]';
    default:
      return 'text-[#64748B]';
  }
}

export function AdminReturnsPanel({
  user,
  orders,
  products,
  ensureOrderItemsLoaded,
  onOrdersUpdated,
  onCatalogChanged,
}: AdminReturnsPanelProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'active' | 'all-rma' | 'cancelled'>('active');
  const [newRmaOpen, setNewRmaOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [newReason, setNewReason] = useState('');
  const [newRefundAmount, setNewRefundAmount] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');

  const [drafts, setDrafts] = useState<
    Record<string, { returnStatus: ReturnStatus; refundAmount: string; returnReason: string }>
  >({});

  const rmaOrders = useMemo(
    () => orders.filter((o) => o.returnStatus && o.returnStatus !== 'Yok'),
    [orders],
  );

  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.status === 'İptal Edildi'),
    [orders],
  );

  const eligibleForNewRma = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.status !== 'İptal Edildi' && (!o.returnStatus || o.returnStatus === 'Yok'),
      ),
    [orders],
  );

  const kpis = useMemo(() => {
    const openCount = rmaOrders.filter(
      (o) => o.returnStatus && ACTIVE_RETURN_STATES.includes(o.returnStatus),
    ).length;
    const completedCount = rmaOrders.filter((o) => o.returnStatus === 'İade Tamamlandı').length;
    const totalRefunded = rmaOrders
      .filter((o) => o.returnStatus === 'İade Tamamlandı' || o.returnStatus === 'İade Onaylandı')
      .reduce((sum, o) => sum + (o.refundAmount ?? o.total), 0);
    return {
      openCount,
      completedCount,
      totalRefunded,
      cancelledCount: cancelledOrders.length,
    };
  }, [rmaOrders, cancelledOrders]);

  const visibleList = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr-TR');
    const base =
      filterMode === 'active'
        ? rmaOrders.filter(
            (o) => o.returnStatus && ACTIVE_RETURN_STATES.includes(o.returnStatus),
          )
        : filterMode === 'all-rma'
          ? rmaOrders
          : cancelledOrders;

    if (!q) return base;
    return base.filter((o) =>
      `${o.orderNumber} ${o.customerName} ${o.shippingCity} ${o.returnReason || ''} ${o.cancelReason || ''}`
        .toLocaleLowerCase('tr-TR')
        .includes(q),
    );
  }, [filterMode, rmaOrders, cancelledOrders, search]);

  async function handleCreateReturnRequest() {
    setErrorMsg('');
    const target = orders.find((o) => o.id === selectedOrderId);
    if (!target) {
      setErrorMsg('Lütfen iade açılacak siparişi seçin.');
      return;
    }
    const reason = newReason.trim().slice(0, 300);
    if (reason.length < 3) {
      setErrorMsg('Lütfen kısa bir iade nedeni girin.');
      return;
    }
    const refundVal = Math.max(
      0,
      Math.min(target.total, Math.round(Number(newRefundAmount || target.total))),
    );

    setBusyId(target.id);
    try {
      const batch = writeBatch(db);
      const historyEntry = {
        status: 'İade Talep Edildi',
        note: reason.slice(0, 200),
        at: new Date().toISOString(),
        actor: (user.email || 'admin').slice(0, 120),
      };
      const nextHistory = [...(target.statusHistory || []), historyEntry].slice(-20);

      batch.update(doc(db, 'orders', target.id), {
        returnStatus: 'İade Talep Edildi',
        returnReason: reason,
        refundAmount: refundVal,
        statusHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      onOrdersUpdated((prev) =>
        prev.map((o) =>
          o.id === target.id
            ? {
                ...o,
                returnStatus: 'İade Talep Edildi',
                returnReason: reason,
                refundAmount: refundVal,
                statusHistory: nextHistory,
              }
            : o,
        ),
      );
      await logAdminAction(user, {
        action: 'return_created',
        targetType: 'order',
        targetId: target.id,
        summary: `İade kaydı açıldı: ${target.orderNumber} (${formatTRY(refundVal)})`,
      });
      setNewRmaOpen(false);
      setSelectedOrderId('');
      setNewReason('');
      setNewRefundAmount('');
      setFilterMode('active');
      setFeedback(`${target.orderNumber} için iade kaydı oluşturuldu.`);
    } catch {
      setErrorMsg('İade kaydı oluşturulamadı.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleUpdateReturn(order: OrderRecord, restockItems = false) {
    const draft = drafts[order.id] ?? {
      returnStatus: order.returnStatus || 'İade Talep Edildi',
      refundAmount: String(order.refundAmount ?? order.total),
      returnReason: order.returnReason || '',
    };

    const cleanRefund = Math.max(
      0,
      Math.min(order.total, Math.round(Number(draft.refundAmount) || 0)),
    );
    const cleanReason = draft.returnReason.trim().slice(0, 300);

    let nextPaymentStatus: PaymentStatus | undefined = order.paymentStatus;
    if (draft.returnStatus === 'İade Tamamlandı') {
      nextPaymentStatus = cleanRefund >= order.total ? 'İade Edildi' : 'Kısmi İade';
    }

    setBusyId(order.id);
    setErrorMsg('');
    try {
      const batch = writeBatch(db);
      const nowTs = serverTimestamp();
      let restockedCount = 0;
      let nextStockAdjusted = order.stockAdjusted === true;

      if (restockItems && nextStockAdjusted) {
        const items = await ensureOrderItemsLoaded(order.id);
        items.forEach((item, idx) => {
          const prod = products.find((p) => p.id === item.productId && p.fromFirestore);
          if (!prod) return;
          batch.update(doc(db, 'products', prod.id), {
            stock: increment(item.quantity),
            updatedAt: nowTs,
          });
          queueStockMovementInBatch(
            batch,
            user,
            {
              productId: prod.id,
              sku: prod.sku,
              productTitle: prod.title,
              previousStock: prod.stock,
              nextStock: prod.stock + item.quantity,
              reason: 'İptal / İade Girişi',
              referenceCode: order.orderNumber,
            },
            idx,
          );
          restockedCount += 1;
        });
        nextStockAdjusted = false;
      }

      const historyEntry = {
        status: draft.returnStatus,
        note: `${cleanReason ? `${cleanReason.slice(0, 120)} · ` : ''}İade: ${formatTRY(cleanRefund)}`,
        at: new Date().toISOString(),
        actor: (user.email || 'admin').slice(0, 120),
      };
      const nextHistory = [...(order.statusHistory || []), historyEntry].slice(-20);

      batch.update(doc(db, 'orders', order.id), {
        returnStatus: draft.returnStatus,
        returnReason: cleanReason,
        refundAmount: cleanRefund,
        ...(nextPaymentStatus ? { paymentStatus: nextPaymentStatus } : {}),
        stockAdjusted: nextStockAdjusted,
        statusHistory: nextHistory,
        updatedAt: nowTs,
      });

      await batch.commit();
      if (restockedCount > 0) {
        await onCatalogChanged();
      }

      onOrdersUpdated((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                returnStatus: draft.returnStatus,
                returnReason: cleanReason,
                refundAmount: cleanRefund,
                paymentStatus: nextPaymentStatus,
                stockAdjusted: nextStockAdjusted,
                statusHistory: nextHistory,
              }
            : o,
        ),
      );

      await logAdminAction(user, {
        action: 'return_updated',
        targetType: 'order',
        targetId: order.id,
        summary: `İade güncellendi (${order.orderNumber}): ${draft.returnStatus} · ${formatTRY(cleanRefund)}${
          restockedCount > 0 ? ' (stok iade edildi)' : ''
        }`,
      });

      setFeedback(
        `${order.orderNumber} iade durumu "${draft.returnStatus}" olarak kaydedildi${
          restockedCount > 0 ? ' ve stoklar geri eklendi.' : '.'
        }`,
      );
    } catch {
      setErrorMsg('İade güncellenirken hata oluştu.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
          <p className="text-xs text-[#64748B]">Açık İade Talebi</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] mt-1">
            {kpis.openCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
          <p className="text-xs text-[#64748B]">Tamamlanan İade</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-[#16A34A] mt-1">
            {kpis.completedCount}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
          <p className="text-xs text-[#64748B]">İade / Geri Ödeme Tutarı</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-[#0F172A] mt-1">
            {formatTRY(kpis.totalRefunded)}
          </p>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
          <p className="text-xs text-[#64748B]">İptal Edilen Sipariş</p>
          <p className="font-mono text-2xl font-semibold tabular-nums text-[#8C2F2F] mt-1">
            {kpis.cancelledCount}
          </p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F1F5F9]">
            {(
              [
                { id: 'active', label: `Açık Talepler (${kpis.openCount})` },
                { id: 'all-rma', label: `Tüm İadeler (${rmaOrders.length})` },
                { id: 'cancelled', label: `İptaller (${kpis.cancelledCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  filterMode === tab.id
                    ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sipariş no, müşteri, neden..."
              className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setNewRmaOpen((v) => !v)}
          className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5 self-start md:self-auto whitespace-nowrap"
        >
          {newRmaOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {newRmaOpen ? 'Formu Kapat' : 'İade Kaydı Aç'}
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#8C2F2F]/40 bg-[#FFFFFF] px-4 py-3 text-xs text-[#8C2F2F]">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 text-xs text-[#0F172A]">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
            {feedback}
          </span>
          <button type="button" onClick={() => setFeedback('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* New RMA Form */}
      {newRmaOpen && (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#0F172A]">
              Sipariş İçin Yeni İade / Değişim Kaydı
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <select
              value={selectedOrderId}
              onChange={(e) => {
                setSelectedOrderId(e.target.value);
                const found = orders.find((o) => o.id === e.target.value);
                if (found) setNewRefundAmount(String(found.total));
              }}
              className="md:col-span-5 h-9 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] cursor-pointer"
            >
              <option value="">Sipariş seçin...</option>
              {eligibleForNewRma.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {o.customerName} ({formatTRY(o.total)})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={newReason}
              onChange={(e) => setNewReason(e.target.value)}
              placeholder="İade nedeni (ör. Kargoda kavanoz hasarlı, yanlış gramaj)"
              className="md:col-span-4 h-9 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]"
            />
            <input
              type="number"
              min={0}
              value={newRefundAmount}
              onChange={(e) => setNewRefundAmount(e.target.value)}
              placeholder="İade Tutarı (₺)"
              className="md:col-span-2 h-9 px-3 text-xs font-mono tabular-nums rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]"
            />
            <button
              type="button"
              disabled={busyId !== null}
              onClick={() => void handleCreateReturnRequest()}
              className="btn-primary h-9 px-3 text-xs md:col-span-1 whitespace-nowrap"
            >
              Aç
            </button>
          </div>
        </div>
      )}

      {/* List */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] divide-y divide-[#E2E8F0]">
        {visibleList.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-[#0F172A]">Bu görünümde kayıt yok</p>
            <p className="text-xs text-[#64748B]">
              Müşterilerden gelen iade veya değişim taleplerini yukarıdaki “İade Kaydı Aç”
              butonuyla takip edebilirsiniz.
            </p>
          </div>
        ) : (
          visibleList.map((order) => {
            const draft = drafts[order.id] ?? {
              returnStatus: order.returnStatus || 'İade Talep Edildi',
              refundAmount: String(order.refundAmount ?? order.total),
              returnReason: order.returnReason || '',
            };
            const isCancelledTab = filterMode === 'cancelled';

            return (
              <div key={order.id} className="p-4 md:p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                      <span className="font-mono font-semibold text-[#0F172A]">
                        {order.orderNumber}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{order.customerName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{order.shippingCity}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#0F172A]">
                        Sipariş: {formatTRY(order.total)}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569]">
                      {isCancelledTab
                        ? `İptal Nedeni: ${order.cancelReason || 'Belirtilmedi'}`
                        : `Neden: ${order.returnReason || 'Belirtilmedi'}`}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 text-xs shrink-0">
                    {!isCancelledTab && (
                      <span
                        className={`font-semibold ${getReturnStatusColor(
                          order.returnStatus || 'Yok',
                        )}`}
                      >
                        {order.returnStatus}
                      </span>
                    )}
                    <span className="text-[#64748B]">
                      Stok: {order.stockAdjusted ? 'Düşülü' : 'İade / Düşülmedi'}
                    </span>
                  </div>
                </div>

                {!isCancelledTab && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t border-[#E2E8F0]">
                    <select
                      value={draft.returnStatus}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [order.id]: {
                            ...draft,
                            returnStatus: e.target.value as ReturnStatus,
                          },
                        }))
                      }
                      className="md:col-span-3 h-8 px-2.5 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] cursor-pointer"
                    >
                      {RETURN_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>

                    <input
                      type="text"
                      value={draft.returnReason}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [order.id]: { ...draft, returnReason: e.target.value },
                        }))
                      }
                      placeholder="İade açıklaması"
                      className="md:col-span-4 h-8 px-2.5 text-xs rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A]"
                    />

                    <input
                      type="number"
                      min={0}
                      max={order.total}
                      value={draft.refundAmount}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [order.id]: { ...draft, refundAmount: e.target.value },
                        }))
                      }
                      placeholder="İade ₺"
                      className="md:col-span-2 h-8 px-2.5 text-xs font-mono tabular-nums rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A]"
                    />

                    <div className="md:col-span-3 flex items-center justify-end gap-2">
                      {order.stockAdjusted && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => void handleUpdateReturn(order, true)}
                          className="h-8 px-2.5 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] text-[11px] font-semibold text-[#C2410C] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Kaydet &amp; Stoğu İade Et
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === order.id}
                        onClick={() => void handleUpdateReturn(order, false)}
                        className="h-8 px-3 rounded-lg bg-[#0F172A] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        {busyId === order.id && <Loader2 className="w-3 h-3 animate-spin" />}
                        Kaydet
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
