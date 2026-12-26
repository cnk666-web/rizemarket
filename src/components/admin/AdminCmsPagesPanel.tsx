import { useCallback, useEffect, useState } from 'react';
import type { User } from '../../lib/authClient';
import { collection, doc, getDocs, serverTimestamp, setDoc } from '../../lib/firestoreCompat';
import { AlertCircle, CheckCircle2, Eye, FileText, Loader2, Save, X } from 'lucide-react';
import type { CmsPageKey, CmsPageRecord } from '../../types';
import { db } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import { CMS_PAGE_META } from '../../lib/validation';

interface AdminCmsPagesPanelProps {
  user: User;
}

const DEFAULT_CMS_PAGES: Record<CmsPageKey, { title: string; subtitle: string; content: string }> = {
  about: {
    title: 'Rizeden.net Hikâyemiz',
    subtitle: 'Kaçkar yaylalarından ve yerel kadın üreticilerden doğrudan sofranıza.',
    content:
      'Rizeden.net, Rize’nin yüksek rakımlı yaylalarında üretilen katkısız kestane balı, ilk hasat çay, köy tereyağı, kolot peyniri ve el emeği yöresel ürünleri aracısız olarak Türkiye’nin dört bir yanına ulaştırmak için kuruldu.\n\nHer ürün doğrudan üreticiden temin edilir, soğuk zincir standartlarına uygun buz akülü kolilerle aynı gün kargoya teslim edilir.',
  },
  'distance-sales': {
    title: 'Mesafeli Satış Sözleşmesi',
    subtitle: '6502 sayılı Tüketicinin Korunması Hakkında Kanun gereği bilgilendirme metni.',
    content:
      'MADDE 1 - TARAFLAR\nSatıcı: Rizeden.net Yöresel Ürünler\nAlıcı: Sipariş formunda bilgileri yer alan müşteri.\n\nMADDE 2 - KONU\nİşbu sözleşmenin konusu, Alıcı’nın Rizeden.net internet sitesinden elektronik ortamda siparişini verdiği ürünlerin satışı ve teslimine ilişkin hak ve yükümlülüklerin belirlenmesidir.\n\nMADDE 3 - TESLİMAT\nSoğuk zincir gerektiren gıda ürünleri hafta içi pazartesi–perşembe günleri özel izole kolilerle gönderilir.',
  },
  'returns-policy': {
    title: 'İade & İptal Koşulları',
    subtitle: 'Taze gıda ve yöresel ürünlerde hasar, iptal ve iade prosedürü.',
    content:
      '1. Sipariş İptali: Kargoya teslim edilmemiş (“Hazırlanıyor” durumundaki) tüm siparişlerinizi tek tıkla iptal edebilirsiniz.\n\n2. Hasarlı Kargo: Teslimat sırasında kırık, akmış veya soğuk zinciri bozulmuş ürün tespit ederseniz kargo görevlisine tutanak tutturarak veya 24 saat içinde fotoğrafla bize ulaşarak ücretsiz yenileme ya da tam para iadesi talep edebilirsiniz.\n\n3. Gıda Dışı Ürünler: Ambalajı açılmamış el sanatları ve Rizespor ürünlerinde 14 gün içinde koşulsuz iade hakkınız bulunur.',
  },
  kvkk: {
    title: 'KVKK Aydınlatma Metni',
    subtitle: '6698 sayılı Kişisel Verilerin Korunması Kanunu kapsamında veri işleme politikası.',
    content:
      'Rizeden.net olarak kişisel verilerinizin güvenliğine önem veriyoruz. Sipariş oluşturma, teslimat, faturalandırma ve müşteri desteği süreçlerinde paylaştığınız ad, telefon, adres ve e-posta bilgileri yalnızca sözleşmesel yükümlülüklerimizi yerine getirmek ve yasal mevzuat gerekliliklerini sağlamak amacıyla işlenir.\n\nVerileriniz üçüncü taraflarla izniniz dışında paylaşılmaz; kargo teslimatı için yalnızca ilgili kargo firmasına iletilir.',
  },
  faq: {
    title: 'Sıkça Sorulan Sorular',
    subtitle: 'Soğuk zincir, kargo süresi, ödeme seçenekleri ve ürün saklama rehberi.',
    content:
      'Soru: Tereyağı ve peynirler yaz aylarında bozulmadan nasıl geliyor?\nCevap: Tüm süt ürünleri strafor destekli termal ambalaj ve gıdaya uygun buz aküleri ile soğuk zincir korunarak gönderilir.\n\nSoru: Üye olmadan sipariş verebilir miyim?\nCevap: Evet, üye olmadan hızlı sipariş oluşturabilir ve size verilen RZM takip kodu ile kargonuzu anlık izleyebilirsiniz.\n\nSoru: Kapıda ödeme seçeneği var mı?\nCevap: Evet, kapıda nakit/kart veya online kart ile ödeme yapabilirsiniz.',
  },
};

const PAGE_KEYS: CmsPageKey[] = ['about', 'distance-sales', 'returns-policy', 'kvkk', 'faq'];

export function AdminCmsPagesPanel({ user }: AdminCmsPagesPanelProps) {
  const [pages, setPages] = useState<Partial<Record<CmsPageKey, CmsPageRecord>>>({});
  const [activeKey, setActiveKey] = useState<CmsPageKey>('about');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');

  const [title, setTitle] = useState(DEFAULT_CMS_PAGES.about.title);
  const [subtitle, setSubtitle] = useState(DEFAULT_CMS_PAGES.about.subtitle);
  const [content, setContent] = useState(DEFAULT_CMS_PAGES.about.content);
  const [published, setPublished] = useState(true);

  const hydrateEditor = useCallback(
    (key: CmsPageKey, map: Partial<Record<CmsPageKey, CmsPageRecord>>) => {
      const existing = map[key];
      const fallback = DEFAULT_CMS_PAGES[key];
      setTitle(existing?.title || fallback.title);
      setSubtitle(existing?.subtitle ?? fallback.subtitle);
      setContent(existing?.content || fallback.content);
      setPublished(existing ? existing.published : true);
    },
    [],
  );

  const loadPages = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const snap = await getDocs(collection(db, 'storePages'));
      const loaded: Partial<Record<CmsPageKey, CmsPageRecord>> = {};
      for (const d of snap.docs) {
        const key = d.id as CmsPageKey;
        if (!PAGE_KEYS.includes(key)) continue;
        const data = d.data();
        loaded[key] = {
          id: key,
          slug: key,
          title: String(data.title || DEFAULT_CMS_PAGES[key].title),
          subtitle: String(data.subtitle || ''),
          content: String(data.content || ''),
          published: data.published !== false,
          updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        };
      }
      setPages(loaded);
      hydrateEditor(activeKey, loaded);
    } catch {
      setErrorMsg('Kurumsal sayfalar yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [activeKey, hydrateEditor]);

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  function handleSelectPage(key: CmsPageKey) {
    setActiveKey(key);
    setPreviewMode(false);
    setErrorMsg('');
    setFeedback('');
    hydrateEditor(key, pages);
  }

  async function handleSave() {
    setErrorMsg('');
    setFeedback('');
    const cleanTitle = title.trim().slice(0, 120);
    const cleanSubtitle = subtitle.trim().slice(0, 240);
    const cleanContent = content.trim().slice(0, 12000);

    if (cleanTitle.length < 2) {
      setErrorMsg('Sayfa başlığı en az 2 karakter olmalıdır.');
      return;
    }
    if (cleanContent.length < 10) {
      setErrorMsg('Sayfa içeriği en az 10 karakter olmalıdır.');
      return;
    }

    setSaving(true);
    try {
      await setDoc(doc(db, 'storePages', activeKey), {
        slug: activeKey,
        title: cleanTitle,
        subtitle: cleanSubtitle,
        content: cleanContent,
        published,
        updatedBy: (user.email || 'admin').slice(0, 160),
        updatedAt: serverTimestamp(),
      });

      await logAdminAction(user, {
        action: 'cms_page_saved',
        targetType: 'cms_page',
        targetId: activeKey,
        summary: `Kurumsal sayfa güncellendi: ${CMS_PAGE_META[activeKey].label} (${published ? 'Yayında' : 'Taslak'})`,
      });

      setPages((prev) => ({
        ...prev,
        [activeKey]: {
          id: activeKey,
          slug: activeKey,
          title: cleanTitle,
          subtitle: cleanSubtitle,
          content: cleanContent,
          published,
          updatedBy: user.email || 'admin',
          updatedAt: new Date(),
        },
      }));
      setFeedback(`"${CMS_PAGE_META[activeKey].label}" sayfası kaydedildi.`);
    } catch {
      setErrorMsg('Sayfa kaydedilemedi. Yetkinizi kontrol edin.');
    } finally {
      setSaving(false);
    }
  }

  const savedRecord = pages[activeKey];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Page Selector */}
      <div className="lg:col-span-4 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden divide-y divide-[#E2E8F0]">
        <div className="px-4 py-3 bg-[#F8FAFC]">
          <p className="text-xs font-semibold text-[#0F172A]">Kurumsal &amp; Yasal Sayfalar</p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Düzenlemek istediğiniz sayfayı seçin
          </p>
        </div>
        {PAGE_KEYS.map((key) => {
          const meta = CMS_PAGE_META[key];
          const rec = pages[key];
          const isSelected = activeKey === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => handleSelectPage(key)}
              className={`w-full px-4 py-3.5 text-left transition-colors cursor-pointer ${
                isSelected ? 'bg-[#FFF7ED]' : 'hover:bg-[#F8FAFC]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-semibold flex items-center gap-2 ${
                    isSelected ? 'text-[#EA580C]' : 'text-[#0F172A]'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  {meta.label}
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    rec
                      ? rec.published
                        ? 'text-[#16A34A]'
                        : 'text-[#64748B]'
                      : 'text-[#64748B]'
                  }`}
                >
                  {rec ? (rec.published ? 'Kayıtlı' : 'Taslak') : 'Varsayılan'}
                </span>
              </div>
              <p className="text-[11px] text-[#64748B] mt-1 line-clamp-1">{meta.description}</p>
            </button>
          );
        })}
      </div>

      {/* Right Page Editor */}
      <div className="lg:col-span-8 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {CMS_PAGE_META[activeKey].label}
            </h2>
            <p className="text-[11px] text-[#64748B]">
              {savedRecord?.updatedAt
                ? `Son güncelleme: ${savedRecord.updatedAt.toLocaleString('tr-TR')} · ${savedRecord.updatedBy || ''}`
                : 'Henüz özelleştirilmedi — varsayılan şablon gösteriliyor'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPreviewMode((v) => !v)}
              className="btn-secondary h-8 px-3 text-xs inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              {previewMode ? 'Düzenle' : 'Önizle'}
            </button>
            <button
              type="button"
              disabled={saving || loading}
              onClick={() => void handleSave()}
              className="btn-primary h-8 px-4 text-xs inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Kaydet
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#8C2F2F]/40 px-3.5 py-2.5 text-xs text-[#8C2F2F]">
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
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-[#0F172A]">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0" />
              {feedback}
            </span>
            <button type="button" onClick={() => setFeedback('')} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#64748B]">
            <Loader2 className="w-4 h-4 animate-spin" />
            Sayfa yükleniyor...
          </div>
        ) : previewMode ? (
          <div className="space-y-4 py-2">
            <div className="border-b border-[#E2E8F0] pb-3">
              <h3 className="font-display text-xl font-semibold text-[#0F172A]">{title}</h3>
              {subtitle && <p className="text-xs text-[#475569] mt-1">{subtitle}</p>}
            </div>
            <div className="text-sm text-[#334155] leading-relaxed whitespace-pre-line">
              {content}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                  Sayfa Başlığı
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                  Alt Başlık / Özet
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  className="w-full h-9 px-3 text-xs rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-[#0F172A]">Sayfa İçeriği</label>
                <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                  {content.length} / 12000
                </span>
              </div>
              <textarea
                rows={12}
                maxLength={12000}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs leading-relaxed rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
              <input
                type="checkbox"
                checked={published}
                onChange={(e) => setPublished(e.target.checked)}
                className="accent-[#EA580C]"
              />
              Sayfayı vitrinde yayında tut
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
