import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import type { User } from '../../lib/authClient';
import { doc, serverTimestamp, setDoc } from '../../lib/firestoreCompat';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Image as ImageIcon,
  Instagram,
  Link2,
  Loader2,
  Mail,
  MapPin,
  Megaphone,
  Phone,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { formatBytesTR, optimizeBannerImage } from '../../lib/imageOptimizer';
import { DEFAULT_HERO_SLIDES, DEFAULT_STORE_SETTINGS } from '../../lib/storeSettings';
import { isSafeHttpUrl } from '../../lib/validation';
import type { CategoryRecord, HeroSlideSetting, StoreSettings } from '../../types';

interface AdminStorefrontSettingsPanelProps {
  user: User;
  settings: StoreSettings;
  categories: CategoryRecord[];
  onSaved: (next: StoreSettings) => void;
}

const SERVER_UPLOAD_PREFIX = '/uploads/products/';

function isServerUploadedUrl(url: string): boolean {
  return url.trim().startsWith(SERVER_UPLOAD_PREFIX);
}

function normalizeHeroSlidesForSave(slides: HeroSlideSetting[]): HeroSlideSetting[] {
  return slides.slice(0, 8).map((s, idx) => ({
    id: idx + 1,
    kicker: s.kicker.trim().slice(0, 80),
    title: s.title.trim().slice(0, 140) || `Vitrin Slayt ${idx + 1}`,
    subtitle: s.subtitle.trim().slice(0, 260),
    imageUrl: s.imageUrl.trim().slice(0, 300),
    ctaLabel: s.ctaLabel.trim().slice(0, 60) || 'Keşfet',
    iconKey: s.iconKey,
    actionType: s.actionType,
    ...(s.actionType === 'category' && s.targetCategory
      ? { targetCategory: s.targetCategory.trim().slice(0, 60) }
      : {}),
  }));
}

function getSlideImageSourceLabel(url: string): string {
  const clean = url.trim();
  if (!clean) return 'Görsel seçilmedi';
  if (clean.startsWith(SERVER_UPLOAD_PREFIX)) return 'Sunucu görseli · değişince eski dosya silinir';
  if (clean.startsWith('/src/assets/')) return 'Yerleşik tema görseli';
  return 'Harici bağlantı';
}

export function AdminStorefrontSettingsPanel({
  user,
  settings,
  categories,
  onSaved,
}: AdminStorefrontSettingsPanelProps) {
  const [draft, setDraft] = useState<StoreSettings>(settings);
  const [expandedSlideId, setExpandedSlideId] = useState<number | null>(
    settings.heroSlides[0]?.id ?? null,
  );
  const [saving, setSaving] = useState(false);
  const [uploadingSlideId, setUploadingSlideId] = useState<number | null>(null);
  const [deletingSlideId, setDeletingSlideId] = useState<number | null>(null);
  const [confirmDeleteSlideId, setConfirmDeleteSlideId] = useState<number | null>(null);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [dragOverSlideId, setDragOverSlideId] = useState<number | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');

  const fileInputRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const skipNextPropSyncRef = useRef(false);

  useEffect(() => {
    if (skipNextPropSyncRef.current) {
      skipNextPropSyncRef.current = false;
      return;
    }
    setDraft(settings);
  }, [settings]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 5000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const isDirty = useMemo(() => {
    const compare = (s: StoreSettings) =>
      JSON.stringify({
        freeShippingThreshold: Number(s.freeShippingThreshold),
        standardShippingFee: Number(s.standardShippingFee),
        announcementEnabled: Boolean(s.announcementEnabled),
        announcementText: s.announcementText,
        contactPhone: s.contactPhone,
        contactEmail: s.contactEmail,
        contactAddress: s.contactAddress,
        instagramUrl: s.instagramUrl,
        heroSlides: s.heroSlides.map((slide) => ({
          kicker: slide.kicker,
          title: slide.title,
          subtitle: slide.subtitle,
          imageUrl: slide.imageUrl,
          ctaLabel: slide.ctaLabel,
          iconKey: slide.iconKey,
          actionType: slide.actionType,
          targetCategory: slide.targetCategory || '',
        })),
      });
    return compare(draft) !== compare(settings);
  }, [draft, settings]);

  const deleteServerImages = async (urls: string[]): Promise<number> => {
    const uniqueServerUrls = Array.from(
      new Set(urls.map((u) => u.trim()).filter((u) => isServerUploadedUrl(u))),
    );
    if (uniqueServerUrls.length === 0) return 0;

    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const response = await fetch('/api/admin/delete-image', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ urls: uniqueServerUrls }),
      });
      if (!response.ok) return 0;
      const data = await response.json();
      return typeof data.deletedCount === 'number' ? data.deletedCount : 0;
    } catch {
      return 0;
    }
  };

  const persistSlidesImmediate = async (
    nextSlides: HeroSlideSetting[],
    auditSummary: string,
  ): Promise<void> => {
    const normalizedSlides = normalizeHeroSlidesForSave(nextSlides);
    const payload = {
      freeShippingThreshold: Number(settings.freeShippingThreshold) || 0,
      standardShippingFee: Number(settings.standardShippingFee) || 0,
      announcementEnabled: Boolean(settings.announcementEnabled),
      announcementText: settings.announcementText.trim().slice(0, 200),
      contactPhone: settings.contactPhone.trim().slice(0, 40),
      contactEmail: settings.contactEmail.trim().slice(0, 160),
      contactAddress: settings.contactAddress.trim().slice(0, 240),
      instagramUrl: settings.instagramUrl.trim().slice(0, 240),
      heroSlides: normalizedSlides,
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'storeSettings', 'storefront'), payload);
    await logAdminAction(user, {
      action: 'settings_updated',
      targetType: 'settings',
      targetId: 'storefront',
      summary: auditSummary,
    });

    skipNextPropSyncRef.current = true;
    onSaved({ ...payload, updatedAt: new Date() });
  };

  const updateSlide = (idx: number, patch: Partial<HeroSlideSetting>) => {
    setDraft((prev) => ({
      ...prev,
      heroSlides: prev.heroSlides.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const moveSlide = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    setDraft((prev) => {
      if (nextIdx < 0 || nextIdx >= prev.heroSlides.length) return prev;
      const copy = [...prev.heroSlides];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      return { ...prev, heroSlides: copy };
    });
  };

  const handleUploadSlideImage = async (idx: number, file: File) => {
    const targetSlide = draft.heroSlides[idx];
    if (!targetSlide) return;

    setErrorMsg('');
    setFeedback('');
    setUploadingSlideId(targetSlide.id);

    try {
      const optimized = await optimizeBannerImage(file);
      const idToken = await user.getIdToken();

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const response = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          imageData: optimized.dataUrl,
          productTitle: targetSlide.title.trim() || `vitrin-banner-${idx + 1}`,
          category: 'banner',
          originalFilename: file.name,
          slotNumber: idx + 1,
        }),
      });

      const data = await response.json();
      if (!response.ok || typeof data.url !== 'string') {
        throw new Error(data.error || 'Banner görseli sunucuya yüklenemedi.');
      }

      const newUrl = data.url.trim();
      const previousUrl = targetSlide.imageUrl.trim();
      const nextSlides = draft.heroSlides.map((s, i) =>
        i === idx ? { ...s, imageUrl: newUrl } : s,
      );

      setDraft((prev) => ({ ...prev, heroSlides: nextSlides }));
      setBrokenImages((prev) => {
        if (!prev[newUrl]) return prev;
        const copy = { ...prev };
        delete copy[newUrl];
        return copy;
      });

      await persistSlidesImmediate(
        nextSlides,
        `Slayt #${idx + 1} görseli güncellendi (${targetSlide.title.trim() || 'Banner'}).`,
      );

      let oldDeleted = false;
      if (
        previousUrl &&
        previousUrl !== newUrl &&
        isServerUploadedUrl(previousUrl) &&
        !nextSlides.some((s) => s.imageUrl.trim() === previousUrl)
      ) {
        const deletedCount = await deleteServerImages([previousUrl]);
        oldDeleted = deletedCount > 0;
      }

      const finalBytes = Number(data.bytes) || optimized.optimizedBytes;
      const metaLabel = `${optimized.width}×${optimized.height} · ${formatBytesTR(finalBytes)}`;
      setFeedback(
        oldDeleted
          ? `Yeni banner görseli yüklendi (${metaLabel}) ve önceki görsel sunucudan otomatik silindi.`
          : `Banner görseli yüklendi (${metaLabel}) ve vitrine kaydedildi.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Görsel yüklenirken beklenmeyen bir hata oluştu.',
      );
    } finally {
      setUploadingSlideId(null);
      const inputEl = fileInputRefs.current[targetSlide.id];
      if (inputEl) inputEl.value = '';
    }
  };

  const handleFileChange = (idx: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    void handleUploadSlideImage(idx, file);
  };

  const handleSlideDrop = (idx: number, _slideId: number, e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverSlideId(null);
    if (uploadingSlideId !== null) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    void handleUploadSlideImage(idx, file);
  };

  const handleClearSlideImage = async (idx: number) => {
    const targetSlide = draft.heroSlides[idx];
    if (!targetSlide || !targetSlide.imageUrl.trim()) return;

    setErrorMsg('');
    setFeedback('');
    setUploadingSlideId(targetSlide.id);

    try {
      const oldUrl = targetSlide.imageUrl.trim();
      const nextSlides = draft.heroSlides.map((s, i) =>
        i === idx ? { ...s, imageUrl: '' } : s,
      );
      setDraft((prev) => ({ ...prev, heroSlides: nextSlides }));

      await persistSlidesImmediate(
        nextSlides,
        `Slayt #${idx + 1} görseli kaldırıldı (${targetSlide.title.trim() || 'Banner'}).`,
      );

      let deletedFromServer = false;
      if (
        isServerUploadedUrl(oldUrl) &&
        !nextSlides.some((s) => s.imageUrl.trim() === oldUrl)
      ) {
        const deletedCount = await deleteServerImages([oldUrl]);
        deletedFromServer = deletedCount > 0;
      }

      setFeedback(
        deletedFromServer
          ? 'Slayt görseli kaldırıldı ve sunucudan silindi.'
          : 'Slayt görseli kaldırıldı.',
      );
    } catch {
      setErrorMsg('Slayt görseli kaldırılırken bir hata oluştu.');
    } finally {
      setUploadingSlideId(null);
    }
  };

  const handleConfirmRemoveSlide = async (idx: number) => {
    if (draft.heroSlides.length <= 1) return;
    const targetSlide = draft.heroSlides[idx];
    if (!targetSlide) return;

    setErrorMsg('');
    setFeedback('');
    setDeletingSlideId(targetSlide.id);
    setConfirmDeleteSlideId(null);

    try {
      const removedUrl = targetSlide.imageUrl.trim();
      const nextSlides = draft.heroSlides.filter((_, i) => i !== idx);
      setDraft((prev) => ({ ...prev, heroSlides: nextSlides }));
      if (expandedSlideId === targetSlide.id) {
        setExpandedSlideId(nextSlides[0]?.id ?? null);
      }

      await persistSlidesImmediate(
        nextSlides,
        `Slayt #${idx + 1} silindi (${targetSlide.title.trim() || 'Banner'}).`,
      );

      let deletedFromServer = false;
      if (
        isServerUploadedUrl(removedUrl) &&
        !nextSlides.some((s) => s.imageUrl.trim() === removedUrl)
      ) {
        const deletedCount = await deleteServerImages([removedUrl]);
        deletedFromServer = deletedCount > 0;
      }

      setFeedback(
        deletedFromServer
          ? 'Slayt silindi ve sunucudaki görseli otomatik olarak temizlendi.'
          : 'Slayt vitrinden kaldırıldı.',
      );
    } catch {
      setErrorMsg('Slayt silinirken bir hata oluştu.');
    } finally {
      setDeletingSlideId(null);
    }
  };

  const addSlide = () => {
    if (draft.heroSlides.length >= 8) return;
    const nextId = Math.max(0, ...draft.heroSlides.map((s) => s.id)) + 1;
    setDraft((prev) => ({
      ...prev,
      heroSlides: [
        ...prev.heroSlides,
        {
          id: nextId,
          kicker: 'Yeni Kampanya',
          title: 'Rize Doğal Seçkisi',
          subtitle: 'Mevsimlik yöresel lezzetleri şimdi keşfedin.',
          imageUrl: '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
          ctaLabel: 'Ürünleri Gör',
          iconKey: 'sparkles',
          actionType: 'scroll',
        },
      ],
    }));
    setExpandedSlideId(nextId);
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');

    const threshold = Number(draft.freeShippingThreshold);
    const fee = Number(draft.standardShippingFee);
    if (!Number.isFinite(threshold) || threshold < 0) {
      setErrorMsg('Ücretsiz kargo alt limiti 0 veya üzeri olmalıdır.');
      return;
    }
    if (!Number.isFinite(fee) || fee < 0) {
      setErrorMsg('Standart kargo ücreti 0 veya üzeri olmalıdır.');
      return;
    }
    if (draft.instagramUrl && !isSafeHttpUrl(draft.instagramUrl)) {
      setErrorMsg('Geçerli bir Instagram adresi girin (https://…).');
      return;
    }
    for (const s of draft.heroSlides) {
      if (!s.title.trim()) {
        setErrorMsg('Her slider kartının ana başlığı dolu olmalıdır.');
        return;
      }
      if (s.imageUrl && !isSafeHttpUrl(s.imageUrl)) {
        setErrorMsg('Slider görsel adresleri geçerli bir URL veya / ile başlayan yol olmalıdır.');
        return;
      }
    }

    setSaving(true);
    try {
      const normalizedSlides = normalizeHeroSlidesForSave(draft.heroSlides);

      const nextUrlSet = new Set(normalizedSlides.map((s) => s.imageUrl.trim()));
      const orphanedServerUrls = settings.heroSlides
        .map((s) => s.imageUrl.trim())
        .filter((u) => isServerUploadedUrl(u) && !nextUrlSet.has(u));

      const payload = {
        freeShippingThreshold: threshold,
        standardShippingFee: fee,
        announcementEnabled: Boolean(draft.announcementEnabled),
        announcementText: draft.announcementText.trim().slice(0, 200),
        contactPhone: draft.contactPhone.trim().slice(0, 40),
        contactEmail: draft.contactEmail.trim().slice(0, 160),
        contactAddress: draft.contactAddress.trim().slice(0, 240),
        instagramUrl: draft.instagramUrl.trim().slice(0, 240),
        heroSlides: normalizedSlides,
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'storeSettings', 'storefront'), payload);

      let cleanedCount = 0;
      if (orphanedServerUrls.length > 0) {
        cleanedCount = await deleteServerImages(orphanedServerUrls);
      }

      await logAdminAction(user, {
        action: 'settings_updated',
        targetType: 'settings',
        targetId: 'storefront',
        summary: `Mağaza ayarları güncellendi (Ücretsiz kargo: ${threshold} TL, Slider: ${normalizedSlides.length} kart).`,
      });
      onSaved({ ...payload, updatedAt: new Date() });
      setConfirmResetAll(false);
      setFeedback(
        cleanedCount > 0
          ? `Mağaza ayarları kaydedildi ve kullanılmayan ${cleanedCount} eski görsel sunucudan silindi.`
          : 'Mağaza ve vitrin ayarları başarıyla kaydedildi.',
      );
    } catch {
      setErrorMsg('Ayarlar kaydedilirken bir hata oluştu.');
    } finally {
      setSaving(false);
    }
  };

  const inputBaseClass =
    'w-full h-10 px-3.5 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] transition-colors focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15';

  const selectBaseClass =
    'w-full h-10 px-3 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] transition-colors focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15 cursor-pointer';

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Inline Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            aria-label="Hata bildirimini kapat"
            className="p-1 text-red-600 hover:text-red-800 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 text-sm text-emerald-900"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{feedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback('')}
            aria-label="Bildirimi kapat"
            className="p-1 text-emerald-700 hover:text-emerald-900 cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Store Operations & Contact Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: Shipping & Top Announcement */}
        <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2 pb-3 border-b border-[#E2E8F0]">
              <Truck className="h-4 w-4 text-[#EA580C] shrink-0" />
              <h3 className="text-sm font-semibold text-[#0F172A]">
                Kargo &amp; Duyuru Şeridi
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="setting-free-shipping"
                  className="block text-xs font-medium text-[#334155] mb-1.5"
                >
                  Ücretsiz Kargo Limiti
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-[#64748B]">
                    ₺
                  </span>
                  <input
                    id="setting-free-shipping"
                    type="number"
                    min="0"
                    step="1"
                    value={draft.freeShippingThreshold}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, freeShippingThreshold: Number(e.target.value) }))
                    }
                    className={`${inputBaseClass} pl-8 font-mono tabular-nums`}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="setting-standard-shipping"
                  className="block text-xs font-medium text-[#334155] mb-1.5"
                >
                  Standart Kargo Ücreti
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-[#64748B]">
                    ₺
                  </span>
                  <input
                    id="setting-standard-shipping"
                    type="number"
                    min="0"
                    step="1"
                    value={draft.standardShippingFee}
                    onChange={(e) =>
                      setDraft((p) => ({ ...p, standardShippingFee: Number(e.target.value) }))
                    }
                    className={`${inputBaseClass} pl-8 font-mono tabular-nums`}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                <Megaphone className="h-4 w-4 text-[#EA580C] shrink-0" />
                Üst Duyuru Şeridi
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={draft.announcementEnabled}
                aria-label="Üst duyuru şeridini mağazada göster"
                onClick={() =>
                  setDraft((p) => ({ ...p, announcementEnabled: !p.announcementEnabled }))
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  draft.announcementEnabled
                    ? 'bg-[#EA580C] border-[#EA580C]'
                    : 'bg-[#E2E8F0] border-[#CBD5E1]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                    draft.announcementEnabled ? 'translate-x-5.5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {draft.announcementEnabled && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="setting-announcement-text"
                    className="text-xs font-medium text-[#334155]"
                  >
                    Duyuru Metni
                  </label>
                  <span className="text-[11px] text-[#64748B] tabular-nums">
                    {draft.announcementText.length}/200
                  </span>
                </div>
                <input
                  id="setting-announcement-text"
                  type="text"
                  value={draft.announcementText}
                  onChange={(e) => setDraft((p) => ({ ...p, announcementText: e.target.value }))}
                  maxLength={200}
                  placeholder="Örn: 1.500 TL üzeri siparişlerde ücretsiz kargo!"
                  className={inputBaseClass}
                />
              </div>
            )}
          </div>
        </section>

        {/* Card 2: Contact & Social */}
        <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#E2E8F0]">
            <Phone className="h-4 w-4 text-[#EA580C] shrink-0" />
            <h3 className="text-sm font-semibold text-[#0F172A]">İletişim &amp; Sosyal Medya</h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="setting-contact-phone"
                className="flex items-center gap-1.5 text-xs font-medium text-[#334155] mb-1.5"
              >
                <Phone className="h-3.5 w-3.5 text-[#64748B]" />
                Telefon
              </label>
              <input
                id="setting-contact-phone"
                type="text"
                value={draft.contactPhone}
                onChange={(e) => setDraft((p) => ({ ...p, contactPhone: e.target.value }))}
                placeholder="+90 464 217 00 53"
                className={`${inputBaseClass} tabular-nums`}
              />
            </div>

            <div>
              <label
                htmlFor="setting-contact-email"
                className="flex items-center gap-1.5 text-xs font-medium text-[#334155] mb-1.5"
              >
                <Mail className="h-3.5 w-3.5 text-[#64748B]" />
                E-posta
              </label>
              <input
                id="setting-contact-email"
                type="email"
                value={draft.contactEmail}
                onChange={(e) => setDraft((p) => ({ ...p, contactEmail: e.target.value }))}
                placeholder="info@rizeden.net"
                className={inputBaseClass}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="setting-contact-address"
              className="flex items-center gap-1.5 text-xs font-medium text-[#334155] mb-1.5"
            >
              <MapPin className="h-3.5 w-3.5 text-[#64748B]" />
              Adres
            </label>
            <input
              id="setting-contact-address"
              type="text"
              value={draft.contactAddress}
              onChange={(e) => setDraft((p) => ({ ...p, contactAddress: e.target.value }))}
              placeholder="Merkez Mahallesi, Atatürk Caddesi No:53, Rize"
              className={inputBaseClass}
            />
          </div>

          <div>
            <label
              htmlFor="setting-instagram-url"
              className="flex items-center gap-1.5 text-xs font-medium text-[#334155] mb-1.5"
            >
              <Instagram className="h-3.5 w-3.5 text-[#64748B]" />
              Instagram URL
            </label>
            <input
              id="setting-instagram-url"
              type="url"
              value={draft.instagramUrl}
              onChange={(e) => setDraft((p) => ({ ...p, instagramUrl: e.target.value }))}
              placeholder="https://instagram.com/rizeden"
              className={inputBaseClass}
            />
          </div>
        </section>
      </div>

      {/* Collapsible Hero Banner Slider Studio */}
      <section className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-4 w-4 text-[#EA580C] shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-[#0F172A]">Ana Sayfa Banner Slider</h3>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {draft.heroSlides.length} / 8
                </span>
              </div>
              <p className="text-xs text-[#64748B] mt-0.5">
                Düzenlemek istediğiniz slayta tıklayın. Yeni görsel yükleyince veya slaytı silince eski görsel sunucudan otomatik silinir.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDraft((p) => ({ ...p, heroSlides: DEFAULT_HERO_SLIDES }))}
              className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Varsayılanlar
            </button>
            <button
              type="button"
              disabled={draft.heroSlides.length >= 8}
              onClick={addSlide}
              className="btn-outline-accent h-9 px-3.5 inline-flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Slayt Ekle
            </button>
          </div>
        </div>

        <div className="divide-y divide-[#E2E8F0]">
          {draft.heroSlides.map((slide, idx) => {
            const isExpanded = expandedSlideId === slide.id;
            const isUploading = uploadingSlideId === slide.id;
            const isDeleting = deletingSlideId === slide.id;
            const isConfirmingDelete = confirmDeleteSlideId === slide.id;
            const isDragOver = dragOverSlideId === slide.id;
            const cleanUrl = slide.imageUrl.trim();
            const hasRenderableImage =
              Boolean(cleanUrl) && isSafeHttpUrl(cleanUrl) && !brokenImages[cleanUrl];
            const isServerFile = isServerUploadedUrl(cleanUrl);

            return (
              <div key={slide.id} className="bg-[#FFFFFF]">
                {/* Accordion Summary Row */}
                <div className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]/70 transition-colors">
                  <button
                    type="button"
                    onClick={() => setExpandedSlideId(isExpanded ? null : slide.id)}
                    aria-expanded={isExpanded}
                    className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="w-16 h-9 rounded-lg overflow-hidden border border-[#E2E8F0] bg-[#0F172A] shrink-0">
                      {hasRenderableImage ? (
                        <img
                          src={cleanUrl}
                          alt={slide.title || `Slayt ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [cleanUrl]: true }))
                          }
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <ImageIcon className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-mono font-semibold text-[#EA580C] tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-sm font-semibold text-[#0F172A] truncate">
                          {slide.title.trim() || 'Başlıksız Slayt'}
                        </span>
                      </div>
                      <p className="text-xs text-[#64748B] truncate mt-0.5">
                        {slide.kicker || slide.ctaLabel} · {getSlideImageSourceLabel(slide.imageUrl)}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || isDeleting}
                      onClick={() => moveSlide(idx, -1)}
                      aria-label="Slaytı yukarı taşı"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#EA580C] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === draft.heroSlides.length - 1 || isDeleting}
                      onClick={() => moveSlide(idx, 1)}
                      aria-label="Slaytı aşağı taşı"
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:text-[#EA580C] disabled:opacity-35 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>

                    {isConfirmingDelete ? (
                      <div className="inline-flex items-center gap-1 ml-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmRemoveSlide(idx)}
                          className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {isDeleting && <Loader2 className="h-3 w-3 animate-spin" />}
                          {isServerFile ? 'Görselle Sil' : 'Sil'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSlideId(null)}
                          className="h-8 px-2 rounded-lg border border-[#CBD5E1] text-xs text-[#475569] hover:text-[#0F172A] cursor-pointer"
                        >
                          Vazgeç
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={draft.heroSlides.length <= 1 || isDeleting}
                        onClick={() => setConfirmDeleteSlideId(slide.id)}
                        aria-label="Slaytı sil"
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-35 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedSlideId(isExpanded ? null : slide.id)}
                      aria-label={isExpanded ? 'Slaytı daralt' : 'Slaytı düzenle'}
                      className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform duration-150 ${
                          isExpanded ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Expanded Editor Drawer */}
                {isExpanded && (
                  <div className="px-5 pb-5 pt-4 border-t border-[#E2E8F0] bg-[#F8FAFC]/50">
                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                      {/* Left: Live Banner Preview & Uploader */}
                      <div className="xl:col-span-5 space-y-3">
                        <input
                          ref={(el) => {
                            fileInputRefs.current[slide.id] = el;
                          }}
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => handleFileChange(idx, e)}
                          className="sr-only"
                          id={`slide-file-input-${slide.id}`}
                        />

                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverSlideId !== slide.id) setDragOverSlideId(slide.id);
                          }}
                          onDragLeave={(e) => {
                            e.preventDefault();
                            if (dragOverSlideId === slide.id) setDragOverSlideId(null);
                          }}
                          onDrop={(e) => handleSlideDrop(idx, slide.id, e)}
                          className={`relative aspect-[16/9] w-full rounded-xl overflow-hidden border transition-all bg-[#0F172A] ${
                            isDragOver
                              ? 'border-[#EA580C] ring-2 ring-[#EA580C]/25'
                              : 'border-[#CBD5E1]'
                          }`}
                        >
                          {hasRenderableImage ? (
                            <img
                              src={cleanUrl}
                              alt={slide.title || `Slayt ${idx + 1} görseli`}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setBrokenImages((prev) => ({ ...prev, [cleanUrl]: true }))
                              }
                              className="absolute inset-0 h-full w-full object-cover"
                            />
                          ) : (
                            <div className="absolute inset-0 bg-gradient-to-br from-[#1E293B] via-[#0F172A] to-[#1C1917] flex flex-col items-center justify-center text-slate-300 px-4 text-center">
                              <Upload className="h-5 w-5 mb-1.5 text-slate-400" />
                              <span className="text-xs font-medium">Görseli buraya sürükleyin</span>
                            </div>
                          )}

                          <div className="absolute inset-0 bg-gradient-to-r from-[#0F172A]/85 via-[#0F172A]/45 to-transparent pointer-events-none" />
                          <div className="absolute inset-x-0 bottom-0 p-3.5 text-left pointer-events-none">
                            {slide.kicker.trim() && (
                              <p className="text-[10px] font-medium text-orange-300 truncate">
                                {slide.kicker}
                              </p>
                            )}
                            <p className="text-sm font-semibold text-white leading-snug line-clamp-1 mt-0.5">
                              {slide.title.trim() || 'Banner Başlığı'}
                            </p>
                            {slide.subtitle.trim() && (
                              <p className="text-[11px] text-slate-200/90 line-clamp-1 mt-0.5">
                                {slide.subtitle}
                              </p>
                            )}
                          </div>

                          {isDragOver && (
                            <div className="absolute inset-0 bg-[#EA580C]/85 flex flex-col items-center justify-center text-white">
                              <Upload className="h-6 w-6 mb-1" />
                              <span className="text-xs font-semibold">Yüklemek için bırakın</span>
                            </div>
                          )}

                          {isUploading && (
                            <div className="absolute inset-0 bg-[#0F172A]/80 backdrop-blur-[2px] flex flex-col items-center justify-center text-white gap-2">
                              <Loader2 className="h-6 w-6 animate-spin text-[#FB923C]" />
                              <span className="text-xs font-medium">Görsel yükleniyor…</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isUploading || isDeleting}
                            onClick={() => fileInputRefs.current[slide.id]?.click()}
                            className="btn-outline-accent h-9 px-3.5 inline-flex items-center justify-center gap-1.5 text-xs flex-1 whitespace-nowrap"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            {cleanUrl ? 'Yeni Görsel Yükle' : 'Görsel Yükle'}
                          </button>

                          {cleanUrl && (
                            <button
                              type="button"
                              disabled={isUploading || isDeleting}
                              onClick={() => void handleClearSlideImage(idx)}
                              className="h-9 px-3 inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-xs font-medium text-[#475569] hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <X className="h-3.5 w-3.5" />
                              Kaldır
                            </button>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor={`slide-image-url-${slide.id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#475569] mb-1"
                          >
                            <Link2 className="h-3 w-3 text-[#64748B]" />
                            Görsel Yolu / URL
                          </label>
                          <input
                            id={`slide-image-url-${slide.id}`}
                            type="text"
                            value={slide.imageUrl}
                            onChange={(e) => updateSlide(idx, { imageUrl: e.target.value })}
                            placeholder="/uploads/products/... veya https://..."
                            className="w-full h-9 px-3 text-xs font-mono rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-[#334155] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15"
                          />
                        </div>
                      </div>

                      {/* Right: Slide Fields */}
                      <div className="xl:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label
                            htmlFor={`slide-kicker-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Üst Etiket
                          </label>
                          <input
                            id={`slide-kicker-${slide.id}`}
                            type="text"
                            value={slide.kicker}
                            onChange={(e) => updateSlide(idx, { kicker: e.target.value })}
                            maxLength={80}
                            className={inputBaseClass}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`slide-cta-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Buton Metni
                          </label>
                          <input
                            id={`slide-cta-${slide.id}`}
                            type="text"
                            value={slide.ctaLabel}
                            onChange={(e) => updateSlide(idx, { ctaLabel: e.target.value })}
                            maxLength={60}
                            className={inputBaseClass}
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`slide-title-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Ana Başlık <span className="text-[#EA580C]">*</span>
                          </label>
                          <input
                            id={`slide-title-${slide.id}`}
                            type="text"
                            value={slide.title}
                            onChange={(e) => updateSlide(idx, { title: e.target.value })}
                            maxLength={140}
                            required
                            className={inputBaseClass}
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label
                            htmlFor={`slide-subtitle-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Alt Açıklama
                          </label>
                          <textarea
                            id={`slide-subtitle-${slide.id}`}
                            rows={2}
                            value={slide.subtitle}
                            onChange={(e) => updateSlide(idx, { subtitle: e.target.value })}
                            maxLength={260}
                            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] placeholder:text-[#64748B] resize-none focus:outline-none focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`slide-icon-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Rozet İkonu
                          </label>
                          <select
                            id={`slide-icon-${slide.id}`}
                            value={slide.iconKey}
                            onChange={(e) =>
                              updateSlide(idx, {
                                iconKey: e.target.value as HeroSlideSetting['iconKey'],
                              })
                            }
                            className={selectBaseClass}
                          >
                            <option value="badge">Doğal Onay</option>
                            <option value="snowflake">Soğuk Zincir</option>
                            <option value="truck">Hızlı Kargo</option>
                            <option value="apple">Taze Meyve</option>
                            <option value="flag">Rizespor</option>
                            <option value="sparkles">Kampanya</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor={`slide-action-${slide.id}`}
                            className="block text-xs font-medium text-[#334155] mb-1.5"
                          >
                            Tıklama Aksiyonu
                          </label>
                          <select
                            id={`slide-action-${slide.id}`}
                            value={slide.actionType}
                            onChange={(e) =>
                              updateSlide(idx, {
                                actionType: e.target.value as HeroSlideSetting['actionType'],
                              })
                            }
                            className={selectBaseClass}
                          >
                            <option value="scroll">Ürünlere Kaydır</option>
                            <option value="category">Kategoriye Git</option>
                            <option value="advisor">Hediye Danışmanı</option>
                          </select>
                        </div>

                        {slide.actionType === 'category' && (
                          <div className="sm:col-span-2">
                            <label
                              htmlFor={`slide-target-cat-${slide.id}`}
                              className="block text-xs font-medium text-[#334155] mb-1.5"
                            >
                              Hedef Kategori
                            </label>
                            <select
                              id={`slide-target-cat-${slide.id}`}
                              value={slide.targetCategory || ''}
                              onChange={(e) => updateSlide(idx, { targetCategory: e.target.value })}
                              className={selectBaseClass}
                            >
                              <option value="">Kategori seçin…</option>
                              {categories.map((c) => (
                                <option key={c.id} value={c.name}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Action Footer */}
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          {confirmResetAll ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[#334155]">
                Varsayılan değerlere dönülsün mü?
              </span>
              <button
                type="button"
                onClick={() => {
                  setDraft(DEFAULT_STORE_SETTINGS);
                  setConfirmResetAll(false);
                }}
                className="h-8 px-3 rounded-lg bg-[#0F172A] text-white text-xs font-medium hover:bg-[#1E293B] cursor-pointer"
              >
                Evet, Sıfırla
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetAll(false)}
                className="h-8 px-3 rounded-lg border border-[#CBD5E1] text-xs font-medium text-[#475569] cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmResetAll(true)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#0F172A] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Varsayılanlara sıfırla
            </button>
          )}
        </div>

        <div className="flex items-center gap-3 self-end sm:self-center">
          {isDirty && (
            <span className="text-xs font-medium text-[#EA580C] whitespace-nowrap">
              Kaydedilmemiş değişiklikler var
            </span>
          )}
          <button
            type="submit"
            disabled={saving || uploadingSlideId !== null || deletingSlideId !== null}
            className="btn-primary h-10 px-5 inline-flex items-center justify-center gap-2 text-sm whitespace-nowrap shrink-0"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {saving ? 'Kaydediliyor…' : 'Değişiklikleri Kaydet'}
          </button>
        </div>
      </div>
    </form>
  );
}
