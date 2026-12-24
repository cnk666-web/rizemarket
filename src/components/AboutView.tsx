import { HERO_IMAGE_URL } from '../data/seedCatalog';

interface AboutViewProps {
  onExplore: () => void;
  onOpenAdvisor: () => void;
}

export function AboutView({ onExplore, onOpenAdvisor }: AboutViewProps) {
  return (
    <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-12 md:py-16 space-y-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
          <h1 className="font-display text-4xl md:text-5xl font-normal text-[#0F172A] leading-[1.12]">
            Yaylalardan sofranıza, emeğin saf hali.
          </h1>
          <p className="text-base text-[#475569] leading-relaxed max-w-lg">
            rizemarket.net; İkizdere’nin yüksek çiçek balını, Çamlıhemşin yaylalarının yayık
            tereyağını, mıhlamalık kolot peynirini, mayıs sürgünü çayı ve el tezgahlarında
            dokunan Rize bezini doğrudan üreticisinden sofranıza ulaştırır.
          </p>
          <p className="text-base text-[#475569] leading-relaxed max-w-lg">
            Soğuk zincir gerektiren peynir ve tereyağını özenle paketliyor, hediye sepeti
            hazırlamak isteyenlere yapay zeka danışmanımızla bütçeye ve damak tadına uygun öneriler
            sunuyoruz.
          </p>
          <div className="flex flex-wrap items-center gap-5 pt-2">
            <button
              type="button"
              onClick={onExplore}
              className="btn-primary px-6 py-3 text-sm"
            >
              Ürünleri İncele
            </button>
            <button
              type="button"
              onClick={onOpenAdvisor}
              className="btn-secondary px-5 py-3 text-sm"
            >
              Danışmana Sor
            </button>
          </div>
        </div>
        <div className="lg:col-span-6 bg-[#F1F5F9] min-h-[340px] overflow-hidden">
          <img
            src={HERO_IMAGE_URL}
            alt="Rize çay bahçeleri ve yöresel kahvaltı sofrası"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-8 border-t border-[#E2E8F0] pt-10">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">01. Doğrudan Yayladan</h2>
          <p className="text-sm text-[#475569] leading-relaxed">
            Bal, tereyağı ve kolot peyniri sezonunda taze olarak küçük aile işletmelerinden temin
            edilir, katkısız haliyle paketlenir.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">02. Hediye & Sofralık Rehberi</h2>
          <p className="text-sm text-[#475569] leading-relaxed">
            “Mıhlama için set arıyorum” ya da “2.000 TL altı yöresel hediye paketi” yazın;
            danışmanımız gerçek stoktaki ürünlerden seçki hazırlasın.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-[#0F172A]">03. Geleneksel El İşçiliği</h2>
          <p className="text-sm text-[#475569] leading-relaxed">
            Coğrafi işaretli Feretiko (Rize bezi) ve el dövmesi bakır sahanlar ustaların elinden
            özenle hediye kutusuna yerleştirilir.
          </p>
        </div>
      </div>
    </section>
  );
}
