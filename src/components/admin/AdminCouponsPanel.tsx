import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from '../../lib/authClient';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from '../../lib/firestoreCompat';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, formatTRY as formatPrice, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { sanitizeCouponCode, sanitizeSlugId, validateCouponForm } from '../../lib/validation';
import type { CategoryRecord, CouponDiscountType, CouponRecord, OrderRecord } from '../../types';
import { AdminPaginationBar } from './AdminPaginationBar';

interface AdminCouponsPanelProps {
  user: User;
  categories: CategoryRecord[];
  orders: OrderRecord[];
}

const EMPTY_COUPON = {
  code: '',
  title: '',
  description: '',
  discountType: 'fixed' as CouponDiscountType,
  discountValue: '100',
  minCartAmount: '750',
  category: 'Tümü',
  expiresLabel: 'Sezon Boyunca Geçerli',
  expiresAt: '',
  perUserLimit: '0',
  autoApply: false,
  usageLimit: '0',
  active: true,
};

export function AdminCouponsPanel({ user, categories, orders }: AdminCouponsPanelProps) {
  const [coupons, setCoupons] = useState<CouponRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_COUPON);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const usageByCode = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orders) {
      if (o.status === 'İptal Edildi' || !o.couponCode) continue;
      const code = o.couponCode.toUpperCase();
      map.set(code, (map.get(code) ?? 0) + 1);
    }
    return map;
  }, [orders]);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(query(collection(db, 'coupons'), orderBy('createdAt', 'desc')));
      const list: CouponRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          code: String(data.code ?? d.id),
          title: String(data.title ?? ''),
          description: String(data.description ?? ''),
          discountType: data.discountType === 'percent' ? 'percent' : 'fixed',
          discountValue: Number(data.discountValue ?? 0),
          minCartAmount: Number(data.minCartAmount ?? 0),
          category: String(data.category ?? 'Tümü'),
          expiresLabel: String(data.expiresLabel ?? ''),
          expiresAt: data.expiresAt ? String(data.expiresAt) : '',
          perUserLimit: Number(data.perUserLimit ?? 0),
          autoApply: data.autoApply === true,
          usageLimit: Number(data.usageLimit ?? 0),
          usedCount: Number(data.usedCount ?? 0),
          active: data.active !== false,
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
      });
      setCoupons(list);
    } catch (err) {
      setErrorMsg('Kuponlar yüklenirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'coupons');
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 4000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const handleGenerateCode = () => {
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    setForm((prev) => ({ ...prev, code: `RIZE${suffix}` }));
  };

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_COUPON);
    setFormOpen(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');

    const code = sanitizeCouponCode(form.code);
    const discountValue = Number(form.discountValue);
    const minCartAmount = Number(form.minCartAmount || 0);
    const usageLimit = Math.floor(Number(form.usageLimit || 0));

    const validationErr = validateCouponForm({
      code,
      title: form.title,
      discountType: form.discountType,
      discountValue,
      minCartAmount,
      usageLimit,
    });
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setSaving(true);
    try {
      const targetId = editingId || sanitizeSlugId(code.toLowerCase(), 'kupon');
      const existingCoupon = coupons.find((c) => c.id === targetId);
      const cleanExpiresAt = /^\d{4}-\d{2}-\d{2}$/.test(form.expiresAt.trim())
        ? form.expiresAt.trim()
        : '';
      const cleanPerUserLimit = Math.max(0, Math.min(100, Math.floor(Number(form.perUserLimit || 0))));
      const payload = {
        code,
        title: form.title.trim().slice(0, 100),
        description: form.description.trim().slice(0, 240),
        discountType: form.discountType,
        discountValue,
        minCartAmount,
        category: form.category.trim().slice(0, 60) || 'Tümü',
        expiresLabel: form.expiresLabel.trim().slice(0, 40),
        expiresAt: cleanExpiresAt,
        perUserLimit: cleanPerUserLimit,
        autoApply: Boolean(form.autoApply),
        usageLimit,
        usedCount: existingCoupon ? existingCoupon.usedCount : 0,
        active: form.active,
        updatedAt: serverTimestamp(),
      };

      if (editingId) {
        await updateDoc(doc(db, 'coupons', editingId), payload);
        await logAdminAction(user, {
          action: 'coupon_updated',
          targetType: 'coupon',
          targetId: editingId,
          summary: `Kupon güncellendi: ${code}`,
        });
        setFeedback(`"${code}" kuponu güncellendi.`);
      } else {
        await setDoc(doc(db, 'coupons', targetId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
        await logAdminAction(user, {
          action: 'coupon_created',
          targetType: 'coupon',
          targetId,
          summary: `Yeni kupon oluşturuldu: ${code}`,
        });
        setFeedback(`"${code}" kuponu oluşturuldu.`);
      }

      resetForm();
      await loadCoupons();
    } catch (err) {
      setErrorMsg('Kupon kaydedilemedi. Kod çakışması veya yetki sorunu olabilir.');
      try {
        handleFirestoreError(err, OperationType.WRITE, 'coupons');
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (coupon: CouponRecord) => {
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'coupons', coupon.id), {
        active: !coupon.active,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(user, {
        action: 'coupon_toggled',
        targetType: 'coupon',
        targetId: coupon.id,
        summary: `Kupon durumu değişti (${coupon.code}): ${!coupon.active ? 'Aktif' : 'Pasif'}`,
      });
      setCoupons((prev) =>
        prev.map((c) => (c.id === coupon.id ? { ...c, active: !c.active } : c)),
      );
      setFeedback(`"${coupon.code}" ${!coupon.active ? 'aktif edildi' : 'pasife alındı'}.`);
    } catch {
      setErrorMsg('Kupon durumu güncellenemedi.');
    }
  };

  const handleDelete = async (coupon: CouponRecord) => {
    setErrorMsg('');
    try {
      await deleteDoc(doc(db, 'coupons', coupon.id));
      await logAdminAction(user, {
        action: 'coupon_deleted',
        targetType: 'coupon',
        targetId: coupon.id,
        summary: `Kupon silindi: ${coupon.code}`,
      });
      setConfirmDeleteId(null);
      setFeedback(`"${coupon.code}" silindi.`);
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id));
    } catch {
      setErrorMsg('Kupon silinemedi.');
    }
  };

  const startEdit = (c: CouponRecord) => {
    setEditingId(c.id);
    setForm({
      code: c.code,
      title: c.title,
      description: c.description,
      discountType: c.discountType,
      discountValue: String(c.discountValue),
      minCartAmount: String(c.minCartAmount),
      category: c.category || 'Tümü',
      expiresLabel: c.expiresLabel,
      expiresAt: c.expiresAt || '',
      perUserLimit: String(c.perUserLimit ?? 0),
      autoApply: Boolean(c.autoApply),
      usageLimit: String(c.usageLimit),
      active: c.active,
    });
    setFormOpen(true);
  };

  const activeCount = useMemo(() => coupons.filter((c) => c.active).length, [coupons]);
  const paginated = coupons.slice((page - 1) * pageSize, page * pageSize);

  const inputClass =
    'w-full h-10 px-3 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15';

  return (
    <div className="space-y-5">
      {/* Compact Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#64748B] tabular-nums">
          <strong className="font-semibold text-[#0F172A]">{activeCount}</strong> aktif ·{' '}
          {coupons.length} toplam kupon
        </p>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCoupons()}
            aria-label="Kuponları yenile"
            className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
          <button
            type="button"
            onClick={() => {
              if (formOpen && !editingId) {
                setFormOpen(false);
              } else {
                setEditingId(null);
                setForm(EMPTY_COUPON);
                setFormOpen(true);
              }
            }}
            className="btn-primary h-9 px-4 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
          >
            {formOpen && !editingId ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {formOpen && !editingId ? 'Formu Kapat' : 'Yeni Kupon'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-600 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-emerald-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Collapsible Coupon Creation / Edit Drawer */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-semibold text-[#0F172A]">
              {editingId ? 'Kuponu Düzenle' : 'Yeni Kupon Oluştur'}
            </h3>
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
            >
              Vazgeç
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">Kupon Kodu</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={form.code}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, code: sanitizeCouponCode(e.target.value) }))
                  }
                  placeholder="RIZE100"
                  required
                  className={`${inputClass} flex-1 font-mono uppercase`}
                />
                <button
                  type="button"
                  onClick={handleGenerateCode}
                  title="Rastgele kod üret"
                  className="h-10 w-10 inline-flex items-center justify-center rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#475569] hover:text-[#EA580C] hover:border-[#FED7AA] cursor-pointer shrink-0"
                >
                  <Sparkles className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">Başlık</label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="Hoş Geldin İndirimi"
                required
                className={inputClass}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                İndirim Tipi
              </label>
              <select
                value={form.discountType}
                onChange={(e) =>
                  setForm((p) => ({ ...p, discountType: e.target.value as CouponDiscountType }))
                }
                className={`${inputClass} cursor-pointer`}
              >
                <option value="fixed">Sabit Tutar (₺)</option>
                <option value="percent">Yüzde (%)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Değer {form.discountType === 'percent' ? '(%)' : '(₺)'}
              </label>
              <input
                type="number"
                min="1"
                max={form.discountType === 'percent' ? 90 : 100000}
                step="1"
                value={form.discountValue}
                onChange={(e) => setForm((p) => ({ ...p, discountValue: e.target.value }))}
                required
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Min. Sepet (₺)
              </label>
              <input
                type="number"
                min="0"
                value={form.minCartAmount}
                onChange={(e) => setForm((p) => ({ ...p, minCartAmount: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">Kategori</label>
              <select
                value={form.category}
                onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                className={`${inputClass} cursor-pointer`}
              >
                <option value="Tümü">Tüm Kategoriler</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Son Kullanma Tarihi
              </label>
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => setForm((p) => ({ ...p, expiresAt: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Toplam Limit (0 = Sınırsız)
              </label>
              <input
                type="number"
                min="0"
                value={form.usageLimit}
                onChange={(e) => setForm((p) => ({ ...p, usageLimit: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Kişi Başı Limit (0 = Sınırsız)
              </label>
              <input
                type="number"
                min="0"
                max="100"
                value={form.perUserLimit}
                onChange={(e) => setForm((p) => ({ ...p, perUserLimit: e.target.value }))}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#334155] mb-1.5">
                Geçerlilik Notu
              </label>
              <input
                type="text"
                value={form.expiresLabel}
                onChange={(e) => setForm((p) => ({ ...p, expiresLabel: e.target.value }))}
                placeholder="31 Aralık'a kadar"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-1">
            <div className="flex-1">
              <label className="block text-xs font-medium text-[#334155] mb-1.5">Açıklama</label>
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="750 TL ve üzeri siparişlerde geçerlidir."
                className={inputClass}
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155] h-10 px-2 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.autoApply}
                onChange={(e) => setForm((p) => ({ ...p, autoApply: e.target.checked }))}
                className="accent-[#EA580C]"
              />
              Sepette Otomatik Uygula
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#334155] h-10 px-2 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={form.active}
                onChange={(e) => setForm((p) => ({ ...p, active: e.target.checked }))}
                className="accent-[#EA580C]"
              />
              Aktif
            </label>

            <button
              type="submit"
              disabled={saving}
              className="btn-primary h-10 px-5 inline-flex items-center justify-center gap-1.5 text-xs whitespace-nowrap shrink-0"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              {saving ? 'Kaydediliyor…' : editingId ? 'Güncelle' : 'Kuponu Kaydet'}
            </button>
          </div>
        </form>
      )}

      {/* Coupons Table */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="h-4 w-4 animate-spin" /> Kuponlar yükleniyor…
          </div>
        ) : coupons.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-medium text-[#0F172A]">Henüz tanımlı kupon yok</p>
            <p className="text-xs text-[#64748B]">
              Yeni bir kampanya kuponu oluşturmak için yukarıdaki “Yeni Kupon” butonunu kullanın.
            </p>
          </div>
        ) : (
          <div className="p-4 space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse min-w-[680px]">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-left text-[#64748B]">
                    <th className="py-2.5 pr-3 font-medium">Kod</th>
                    <th className="py-2.5 px-3 font-medium">Kampanya</th>
                    <th className="py-2.5 px-3 font-medium">İndirim</th>
                    <th className="py-2.5 px-3 font-medium">Min. Sepet</th>
                    <th className="py-2.5 px-3 font-medium">Kullanım</th>
                    <th className="py-2.5 px-3 font-medium">Durum</th>
                    <th className="py-2.5 pl-3 font-medium text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginated.map((c) => {
                    const realUses = usageByCode.get(c.code.toUpperCase()) ?? 0;
                    const todayIso = new Date().toISOString().slice(0, 10);
                    const isExpired = Boolean(c.expiresAt && c.expiresAt < todayIso);
                    return (
                      <tr key={c.id} className="hover:bg-[#F8FAFC] transition-colors">
                        <td className="py-3 pr-3 font-mono font-semibold text-[#0F172A]">
                          {c.code}
                          {c.autoApply && (
                            <span className="block font-sans text-[10px] font-medium text-[#EA580C]">
                              Otomatik Kampanya
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <p className="font-medium text-[#0F172A]">{c.title}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {c.category}
                            {c.expiresAt ? ` · Son: ${c.expiresAt}` : c.expiresLabel ? ` · ${c.expiresLabel}` : ''}
                            {c.perUserLimit && c.perUserLimit > 0 ? ` · Kişi başı ${c.perUserLimit}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 font-mono font-semibold text-[#0F172A] tabular-nums">
                          {c.discountType === 'percent'
                            ? `%${c.discountValue}`
                            : formatPrice(c.discountValue)}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-[#475569]">
                          {c.minCartAmount > 0 ? formatPrice(c.minCartAmount) : 'Yok'}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-[#64748B]">
                          {realUses}
                          {c.usageLimit > 0 ? ` / ${c.usageLimit}` : ''}
                        </td>
                        <td className="py-3 px-3">
                          {isExpired ? (
                            <span className="text-xs font-semibold text-[#8C2F2F]">
                              Süresi Doldu
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleToggleActive(c)}
                              className={`text-xs font-semibold cursor-pointer hover:underline ${
                                c.active ? 'text-[#16A34A]' : 'text-[#64748B]'
                              }`}
                            >
                              {c.active ? 'Aktif' : 'Pasif'}
                            </button>
                          )}
                        </td>
                        <td className="py-3 pl-3 text-right whitespace-nowrap space-x-3">
                          <button
                            type="button"
                            onClick={() => startEdit(c)}
                            className="text-xs font-medium text-[#EA580C] hover:underline cursor-pointer"
                          >
                            Düzenle
                          </button>
                          {confirmDeleteId === c.id ? (
                            <span className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleDelete(c)}
                                className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                              >
                                Sil
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-xs text-[#64748B] hover:underline cursor-pointer"
                              >
                                Vazgeç
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(c.id)}
                              aria-label="Kuponu sil"
                              className="text-[#64748B] hover:text-red-600 align-middle cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5 inline" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <AdminPaginationBar
              page={page}
              pageSize={pageSize}
              totalItems={coupons.length}
              onPageChange={setPage}
              itemLabel="kupon"
            />
          </div>
        )}
      </div>
    </div>
  );
}
