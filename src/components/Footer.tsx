import { useEffect, useState } from 'react';
import type { User } from '../lib/authClient';
import {
  ArrowUp,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Mail,
  MapPin,
  Clock,
  ShieldCheck,
  Snowflake,
  Truck,
  User as UserIcon,
  X,
} from 'lucide-react';
import type { ActiveView, CategoryRecord, ProductCategory } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { BrandLogo } from './BrandLogo';

interface FooterProps {
  activeView: ActiveView;
  categories: CategoryRecord[];
  selectedCategory: 'Tümü' | ProductCategory;
  user: User | null;
  isAdmin: boolean;
  onNavigate: (view: ActiveView) => void;
  onSelectCategory: (category: 'Tümü' | ProductCategory) => void;
  onOpenAuth: () => void;
  onSignOut: () => Promise<void>;
}

type PolicyTopic = 'shipping' | 'returns' | 'privacy';

const POLICY_CONTENT: Record<
  PolicyTopic,
  { title: string; subtitle: string; sections: { heading: string; body: string }[] }
> = {
  shipping: {
    title: 'Kargo ve Soğuk Zincir Teslimat',
    subtitle: 'Rize yaylalarından Türkiye’nin dört bir yanına güvenli gönderim',
    sections: [
      {
        heading: 'Ücretsiz Kargo Koşulu',
        body: `₺${FREE_SHIPPING_THRESHOLD.toLocaleString('tr-TR')} ve üzeri tüm siparişlerinizde kargo ücretsizdir. Bu tutarın altındaki siparişlerde standart kargo ücreti ₺${STANDARD_SHIPPING_FEE} olarak uygulanır.`,
      },
      {
        heading: 'Buz Akülü Soğuk Zincir Paketleme',
        body: 'Köy tereyağı, kolot peyniri, telli peynir ve hassas kahvaltılık ürünlerimiz özel ısı yalıtımlı termal kutularda, gıda uyumlu buz aküleriyle desteklenerek kargoya teslim edilir.',
      },
      {
        heading: 'Hazırlama ve Teslim Süresi',
        body: '12:00’den önce verilen siparişler bugün kargoda, sonraki siparişler ertesi iş günü Rize’den özenle hazırlanıp kargolanır. Soğuk zincir ürünlerinde hafta sonu beklemeyi önlemek için sevkiyat planlaması tazelik odaklı yapılır.',
      },
    ],
  },
  returns: {
    title: 'İade ve Değişim Koşulları',
    subtitle: 'Şeffaf ve müşteri memnuniyeti odaklı iade güvencesi',
    sections: [
      {
        heading: '14 Gün İade Hakkı',
        body: 'Ambalajı açılmamış, bozulabilir nitelikte olmayan ürünlerde (Rize bezi, bakır sahan, kuru çay, hediyelik eşya vb.) teslimat tarihinden itibaren 14 gün içinde iade talebi oluşturabilirsiniz.',
      },
      {
        heading: 'Hasarlı veya Eksik Teslimat',
        body: 'Kargo sürecinde kırılan, sızıntı yapan veya soğuk zinciri bozulan tüm gıda ürünleri koşulsuz olarak yeniden gönderilir ya da ücret iadesi yapılır. Hesabım sayfasındaki Soru & Taleplerim bölümünden bize kolayca ulaşabilirsiniz.',
      },
      {
        heading: 'Ödeme İadesi Süreci',
        body: 'Onaylanan iadelerde ödemeniz, kullandığınız ödeme yöntemine bağlı olarak 3–5 iş günü içerisinde hesabınıza yansıtılır.',
      },
    ],
  },
  privacy: {
    title: 'Gizlilik ve KVKK Aydınlatma Metni',
    subtitle: 'Kişisel verilerinizin korunması ve veri güvenliği ilkelerimiz',
    sections: [
      {
        heading: 'Veri Güvenliği',
        body: 'Rizeden.net üzerinden gerçekleştirilen tüm oturum ve sipariş işlemleri güncel şifreleme protokolleri ile korunur. Kredi kartı bilgileriniz sunucularımızda saklanmaz.',
      },
      {
        heading: 'Kişisel Verilerin İşlenme Amacı',
        body: 'Ad, soyad, teslimat adresi, telefon ve e-posta bilgileriniz yalnızca siparişlerinizin hazırlanması, kargo teslimatı, faturalandırma ve talep/destek süreçlerinin yürütülmesi amacıyla işlenir.',
      },
      {
        heading: 'KVKK Kapsamındaki Haklarınız',
        body: '6698 sayılı Kişisel Verilerin Korunması Kanunu uyarınca verilerinize erişme, düzeltme veya silinmesini talep etme hakkına sahipsiniz. Taleplerinizi destek@rizeden.net adresine iletebilirsiniz.',
      },
    ],
  },
};

export function Footer({
  activeView,
  categories,
  selectedCategory,
  user,
  isAdmin,
  onNavigate,
  onSelectCategory,
  onOpenAuth,
  onSignOut,
}: FooterProps) {
  const [activePolicy, setActivePolicy] = useState<PolicyTopic | null>(null);

  useEffect(() => {
    if (!activePolicy) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivePolicy(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activePolicy]);

  const featuredCategories = categories.slice(0, 6);

  function goToView(view: ActiveView) {
    onNavigate(view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goToCategory(category: 'Tümü' | ProductCategory) {
    onSelectCategory(category);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const currentPolicy = activePolicy ? POLICY_CONTENT[activePolicy] : null;

  return (
    <>
      <footer className="border-t border-[#E2E8F0] bg-[#FFFFFF] mt-14">
        <div className="max-w-[1280px] mx-auto px-5 md:px-10">
          {/* Trust & Assurance Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 py-8 border-b border-[#E2E8F0]">
            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-[#0F172A]">Ücretsiz Kargo</p>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  ₺{FREE_SHIPPING_THRESHOLD.toLocaleString('tr-TR')} üzeri tüm siparişlerde
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center shrink-0">
                <Snowflake className="w-4 h-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-[#0F172A]">Soğuk Zincir Güvencesi</p>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  Peynir ve tereyağında buz akülü termal kutu
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-[#0F172A]">Doğrudan Rize’den</p>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  Katkısız yayla üreticilerinden taze tedarik
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </span>
              <div>
                <p className="text-[13px] font-semibold text-[#0F172A]">Güvenli & Esnek Ödeme</p>
                <p className="text-xs text-[#64748B] mt-0.5 leading-relaxed">
                  Kredi kartı ve kapıda ödeme seçeneği
                </p>
              </div>
            </div>
          </div>

          {/* Main Multi-Column Navigation Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-10 py-12">
            {/* Brand & Contact Column */}
            <div className="sm:col-span-2 lg:col-span-4 space-y-4">
              <button
                type="button"
                onClick={() => goToView('store')}
                aria-label="Rizeden.net Ana Sayfa"
                className="group inline-flex items-center cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C] focus-visible:ring-offset-2"
              >
                <BrandLogo size="lg" showTagline />
              </button>

              <p className="text-[13px] text-[#475569] leading-relaxed max-w-sm">
                Rize yaylalarının katkısız Anzer balını, haftalık yayık köy tereyağını, kolot
                peynirini, ilk hasat çayını ve coğrafi işaretli yöresel değerlerini tazeliğini
                koruyarak sofranıza ulaştırıyoruz.
              </p>

              <div className="pt-1 space-y-2 text-xs text-[#475569]">
                <p className="inline-flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                  <span>Merkez, Rize · Türkiye</span>
                </p>
                <p className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                  <a
                    href="mailto:destek@rizeden.net"
                    className="hover:text-[#EA580C] transition-colors"
                  >
                    destek@rizeden.net
                  </a>
                </p>
                <p className="inline-flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                  <span>Hafta içi 09:00 – 18:00 müşteri desteği</span>
                </p>
              </div>
            </div>

            {/* Categories Column */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="font-display text-[13px] font-semibold text-[#0F172A]">Kategoriler</h3>
              <ul className="space-y-2.5 text-[13px] text-[#475569]">
                <li>
                  <button
                    type="button"
                    onClick={() => goToCategory('Tümü')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'catalog' && selectedCategory === 'Tümü'
                        ? 'text-[#EA580C] font-semibold'
                        : ''
                    }`}
                  >
                    Tüm Ürünler
                  </button>
                </li>
                {featuredCategories.map((cat) => {
                  const isCurrent = activeView === 'catalog' && selectedCategory === cat.name;
                  return (
                    <li key={cat.id}>
                      <button
                        type="button"
                        onClick={() => goToCategory(cat.name)}
                        className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                          isCurrent ? 'text-[#EA580C] font-semibold' : ''
                        }`}
                      >
                        {cat.name}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Explore / Corporate Column */}
            <div className="lg:col-span-2 space-y-4">
              <h3 className="font-display text-[13px] font-semibold text-[#0F172A]">Mağaza</h3>
              <ul className="space-y-2.5 text-[13px] text-[#475569]">
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('store')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'store' ? 'text-[#EA580C] font-semibold' : ''
                    }`}
                  >
                    Ana Sayfa
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('women-project')}
                    className={`cursor-pointer transition-colors hover:text-[#BE123C] text-left ${
                      activeView === 'women-project'
                        ? 'text-[#BE123C] font-semibold'
                        : 'text-[#9F1239] dark:text-[#FDA4AF] font-medium'
                    }`}
                  >
                    Kadın Emeği Projesi
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('about')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'about' ? 'text-[#EA580C] font-semibold' : ''
                    }`}
                  >
                    Hikâyemiz
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('advisor')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'advisor' ? 'text-[#EA580C] font-semibold' : ''
                    }`}
                  >
                    Alışveriş Danışmanı
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('orders')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'orders' ? 'text-[#EA580C] font-semibold' : ''
                    }`}
                  >
                    Sipariş Takip
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => goToView('cart')}
                    className={`cursor-pointer transition-colors hover:text-[#EA580C] text-left ${
                      activeView === 'cart' ? 'text-[#EA580C] font-semibold' : ''
                    }`}
                  >
                    Sepetim
                  </button>
                </li>
              </ul>
            </div>

            {/* Customer Care & Member Account Column */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="font-display text-[13px] font-semibold text-[#0F172A]">
                Müşteri Hizmetleri
              </h3>
              <ul className="space-y-2.5 text-[13px] text-[#475569]">
                <li>
                  <button
                    type="button"
                    onClick={() => setActivePolicy('shipping')}
                    className="cursor-pointer transition-colors hover:text-[#EA580C] text-left"
                  >
                    Kargo ve Soğuk Zincir
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setActivePolicy('returns')}
                    className="cursor-pointer transition-colors hover:text-[#EA580C] text-left"
                  >
                    İade ve Değişim Koşulları
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setActivePolicy('privacy')}
                    className="cursor-pointer transition-colors hover:text-[#EA580C] text-left"
                  >
                    Gizlilik ve KVKK
                  </button>
                </li>
              </ul>

              {/* Account Section */}
              <div className="pt-4 mt-4 border-t border-[#E2E8F0] space-y-2.5">
                {user ? (
                  <>
                    <button
                      type="button"
                      onClick={() => goToView('account')}
                      className={`w-full flex items-center gap-2 text-[13px] cursor-pointer transition-colors text-left ${
                        activeView === 'account'
                          ? 'text-[#EA580C] font-semibold'
                          : 'text-[#0F172A] font-medium hover:text-[#EA580C]'
                      }`}
                    >
                      <UserIcon className="w-3.5 h-3.5 text-[#EA580C] shrink-0" />
                      <span className="truncate">{user.displayName || user.email}</span>
                    </button>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => goToView('admin')}
                        className={`w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          activeView === 'admin'
                            ? 'bg-[#EA580C] border-[#EA580C] text-white'
                            : 'bg-[#FFF7ED] border-[#FED7AA] text-[#EA580C] hover:bg-[#EA580C] hover:text-white'
                        }`}
                      >
                        <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                        <span>Yönetim Paneli</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={onSignOut}
                      className="inline-flex items-center gap-1.5 text-xs text-[#64748B] hover:text-[#0F172A] cursor-pointer transition-colors whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Çıkış Yap</span>
                    </button>
                  </>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs text-[#64748B]">
                      Siparişlerinizi takip etmek ve adreslerinizi kaydetmek için oturum açın.
                    </p>
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="btn-secondary inline-flex items-center justify-center gap-2 px-4 py-2 text-xs whitespace-nowrap"
                    >
                      <UserIcon className="w-3.5 h-3.5" />
                      <span>Giriş Yap / Üye Ol</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Legal & Payment Summary Bar */}
          <div className="border-t border-[#E2E8F0] py-6 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs text-[#64748B]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="font-medium text-[#0F172A]">© 2026 Rizeden.net</span>
              <span aria-hidden="true">·</span>
              <span>Tüm hakları saklıdır.</span>
              <span aria-hidden="true">·</span>
              <span>Rize Yöresel Ürünler Mağazası</span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2 text-[#64748B]">
                <span>Kredi Kartı</span>
                <span aria-hidden="true">·</span>
                <span>Kapıda Ödeme</span>
                <span aria-hidden="true">·</span>
                <span>256-bit SSL</span>
              </div>
              <button
                type="button"
                onClick={scrollToTop}
                className="inline-flex items-center gap-1 text-[#475569] hover:text-[#EA580C] font-medium cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>Yukarı çık</span>
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Policy Information Modal */}
      {currentPolicy && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="footer-policy-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/50 backdrop-blur-xs"
          onClick={() => setActivePolicy(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-[0_24px_48px_-12px_rgba(15,23,42,0.28)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-[#E2E8F0]">
              <div>
                <h2
                  id="footer-policy-title"
                  className="font-display text-lg font-semibold text-[#0F172A]"
                >
                  {currentPolicy.title}
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">{currentPolicy.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                aria-label="Pencereyi kapat"
                className="w-8 h-8 rounded-lg border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-6 py-5 space-y-4 max-h-[65vh] overflow-y-auto">
              {currentPolicy.sections.map((item) => (
                <div key={item.heading} className="space-y-1">
                  <h3 className="text-sm font-semibold text-[#0F172A]">{item.heading}</h3>
                  <p className="text-[13px] text-[#475569] leading-relaxed">{item.body}</p>
                </div>
              ))}
            </div>

            <div className="px-6 py-4 border-t border-[#E2E8F0] bg-[#F8FAFC] flex justify-end">
              <button
                type="button"
                onClick={() => setActivePolicy(null)}
                className="btn-primary px-4 py-2 text-xs"
              >
                Anladım
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
