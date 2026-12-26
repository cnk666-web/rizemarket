import { Printer, X } from 'lucide-react';
import type { OrderItemRecord, OrderRecord } from '../../types';
import { formatTRY as formatPrice } from '../../lib/firebase';

interface AdminOrderPrintModalProps {
  order: OrderRecord;
  items: OrderItemRecord[];
  onClose: () => void;
}

export function AdminOrderPrintModal({ order, items, onClose }: AdminOrderPrintModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 backdrop-blur-[2px] p-4 print:bg-white print:p-0 print:static"
      role="dialog"
      aria-modal="true"
      aria-label="Sipariş Fişi ve Kargo Etiketi"
    >
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto print:border-0 print:shadow-none print:rounded-none print:max-w-none print:max-h-none">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E2E8F0] print:hidden">
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Sipariş Fişi &amp; Kargo Etiketi ·{' '}
            <span className="font-mono text-[#EA580C]">{order.orderNumber}</span>
          </h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-primary h-9 px-4 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              Yazdır
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 text-[#0F172A]">
          <div className="flex items-start justify-between border-b border-[#E2E8F0] pb-4">
            <div>
              <p className="font-display text-xl font-semibold tracking-tight text-[#0F172A]">
                Rizeden.net
              </p>
              <p className="text-xs text-[#64748B] mt-0.5">Doğrudan Rize Üreticisinden Sofranıza</p>
            </div>
            <div className="text-right text-xs space-y-1">
              <p className="font-mono font-semibold text-sm text-[#0F172A]">{order.orderNumber}</p>
              {order.trackingCode && (
                <p className="font-mono text-[#475569]">Takip: {order.trackingCode}</p>
              )}
              <p className="text-[#64748B] tabular-nums">
                {order.createdAt ? order.createdAt.toLocaleString('tr-TR') : ''}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border border-[#E2E8F0] rounded-xl p-4 bg-[#F8FAFC]">
            <div>
              <p className="text-[11px] font-semibold text-[#64748B] mb-1.5">
                Alıcı &amp; Teslimat Adresi
              </p>
              <p className="text-sm font-semibold text-[#0F172A]">{order.customerName}</p>
              <p className="text-xs text-[#334155] tabular-nums mt-0.5">{order.customerPhone}</p>
              <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
                {order.shippingAddress}
                <br />
                {order.postalCode} {order.shippingCity}
              </p>
            </div>
            <div className="space-y-1 text-xs text-[#334155]">
              <p className="text-[11px] font-semibold text-[#64748B] mb-1.5">
                Sipariş &amp; Kargo Özeti
              </p>
              <p>
                <span className="text-[#64748B]">Durum:</span>{' '}
                <strong className="text-[#0F172A]">{order.status}</strong>
              </p>
              <p>
                <span className="text-[#64748B]">Ödeme:</span>{' '}
                <strong className="text-[#0F172A]">
                  {order.paymentMethod}
                  {order.paymentStatus ? ` (${order.paymentStatus})` : ''}
                </strong>
              </p>
              {order.invoiceType === 'Kurumsal' && (
                <p>
                  <span className="text-[#64748B]">Fatura:</span>{' '}
                  <strong className="text-[#0F172A]">
                    {order.invoiceTitle || 'Kurumsal'}
                    {order.invoiceTaxNumber ? ` · VN: ${order.invoiceTaxNumber}` : ''}
                    {order.invoiceTaxOffice ? ` (${order.invoiceTaxOffice})` : ''}
                  </strong>
                </p>
              )}
              {order.invoiceNumber && (
                <p className="font-mono">
                  <span className="text-[#64748B] font-sans">Fatura No:</span>{' '}
                  <strong className="text-[#0F172A]">{order.invoiceNumber}</strong>
                </p>
              )}
              {order.carrier && (
                <p>
                  <span className="text-[#64748B]">Kargo:</span>{' '}
                  <strong className="text-[#0F172A]">{order.carrier}</strong>
                </p>
              )}
              {order.cargoTrackingNumber && (
                <p className="font-mono">
                  <span className="text-[#64748B] font-sans">Kargo No:</span>{' '}
                  <strong className="text-[#0F172A]">{order.cargoTrackingNumber}</strong>
                </p>
              )}
              {order.estimatedDelivery && (
                <p>
                  <span className="text-[#64748B]">Tahmini Teslim:</span>{' '}
                  <strong className="text-[#0F172A]">{order.estimatedDelivery}</strong>
                </p>
              )}
              {order.customerNote && (
                <p className="pt-1 text-[#0F172A]">
                  <span className="text-[#64748B]">Not:</span> {order.customerNote}
                </p>
              )}
            </div>
          </div>

          <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-left text-[#64748B]">
                  <th className="py-2.5 px-3 font-medium">Ürün</th>
                  <th className="py-2.5 px-2 font-medium">Seçenek</th>
                  <th className="py-2.5 px-2 font-medium text-right">Adet</th>
                  <th className="py-2.5 px-2 font-medium text-right">Birim</th>
                  <th className="py-2.5 px-3 font-medium text-right">Tutar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 px-3 font-medium text-[#0F172A]">{item.title}</td>
                    <td className="py-2.5 px-2 text-[#64748B]">{item.variant || '—'}</td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#475569]">
                      {formatPrice(item.unitPrice)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#0F172A]">
                      {formatPrice(item.unitPrice * item.quantity)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <div className="w-64 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#64748B]">Ara Toplam</span>
                <span className="font-mono tabular-nums text-[#0F172A]">
                  {formatPrice(order.subtotal)}
                </span>
              </div>
              {Boolean(order.discountAmount && order.discountAmount > 0) && (
                <div className="flex justify-between text-[#16A34A]">
                  <span>İndirim {order.couponCode ? `(${order.couponCode})` : ''}</span>
                  <span className="font-mono tabular-nums">
                    -{formatPrice(order.discountAmount || 0)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-[#64748B]">Kargo</span>
                <span className="font-mono tabular-nums text-[#0F172A]">
                  {order.shippingFee === 0 ? 'Ücretsiz' : formatPrice(order.shippingFee)}
                </span>
              </div>
              <div className="flex justify-between pt-2.5 border-t border-[#E2E8F0] text-sm font-semibold text-[#0F172A]">
                <span>Genel Toplam</span>
                <span className="font-mono tabular-nums">{formatPrice(order.total)}</span>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-dashed border-[#CBD5E1] flex items-center justify-between text-[11px] text-[#64748B]">
            <span>Paketleme Kontrolü: [ ] Soğuk Zincir [ ] Darbe Korumalı</span>
            <span>rizeden.net</span>
          </div>
        </div>
      </div>
    </div>
  );
}
