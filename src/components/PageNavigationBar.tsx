import { ArrowLeft, ChevronRight, Home } from 'lucide-react';
import type { ActiveView, Product, ProductCategory } from '../types';

export interface BreadcrumbItem {
  label: string;
  onClick?: () => void;
  current?: boolean;
}

interface PageNavigationBarProps {
  activeView: ActiveView;
  selectedCategory: 'Tümü' | ProductCategory;
  activeProduct: Product | null;
  isRizesporTheme?: boolean;
  previousLabel: string;
  onBack: () => void;
  onGoHome: () => void;
  onOpenCatalog: (category: 'Tümü' | ProductCategory) => void;
}

export function PageNavigationBar({
  activeView,
  selectedCategory,
  activeProduct,
  isRizesporTheme: isRizesporThemeProp,
  previousLabel,
  onBack,
  onGoHome,
  onOpenCatalog,
}: PageNavigationBarProps) {
  if (activeView === 'store') return null;

  const isRizesporTheme =
    isRizesporThemeProp ??
    ((activeView === 'catalog' && selectedCategory === 'Rizespor') ||
      (activeView === 'product' && activeProduct?.category === 'Rizespor'));

  const isProductView = activeView === 'product';
  const maxWidthClass = isProductView ? 'max-w-[1040px] px-4 md:px-6' : 'max-w-[1280px] px-4 md:px-10';

  const crumbs: BreadcrumbItem[] = [
    { label: 'Ana Sayfa', onClick: onGoHome },
  ];

  if (activeView === 'catalog') {
    if (selectedCategory === 'Tümü') {
      crumbs.push({ label: 'Ürünler', current: true });
    } else {
      crumbs.push({ label: 'Ürünler', onClick: () => onOpenCatalog('Tümü') });
      crumbs.push({ label: selectedCategory, current: true });
    }
  } else if (activeView === 'product') {
    crumbs.push({ label: 'Ürünler', onClick: () => onOpenCatalog('Tümü') });
    if (activeProduct) {
      crumbs.push({
        label: activeProduct.category,
        onClick: () => onOpenCatalog(activeProduct.category),
      });
      crumbs.push({ label: activeProduct.title, current: true });
    }
  } else if (activeView === 'cart') {
    crumbs.push({ label: 'Sepetim', current: true });
  } else if (activeView === 'advisor') {
    crumbs.push({ label: 'Alışveriş Danışmanı', current: true });
  } else if (activeView === 'orders') {
    crumbs.push({ label: 'Siparişlerim', current: true });
  } else if (activeView === 'admin') {
    crumbs.push({ label: 'Yönetim Paneli', current: true });
  } else if (activeView === 'account') {
    crumbs.push({ label: 'Hesabım', current: true });
  } else if (activeView === 'about') {
    crumbs.push({ label: 'Hikâyemiz', current: true });
  } else if (activeView === 'women-project') {
    crumbs.push({ label: 'Kadın Emeği', current: true });
  }

  return (
    <div className={`${maxWidthClass} mx-auto pt-3.5 md:pt-5 pb-0`}>
      <div
        className={
          isRizesporTheme
            ? 'rizespor-jersey-surface rounded-xl border'
            : 'flex flex-wrap items-center gap-2.5 sm:gap-3 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
        }
      >
        <div
          className={
            isRizesporTheme
              ? 'rizespor-jersey-veil flex flex-wrap items-center gap-2.5 sm:gap-3 px-3 py-2'
              : 'contents'
          }
        >
          <button
            type="button"
            onClick={onBack}
            aria-label={`Geri dön: ${previousLabel}`}
            title={`Önceki sayfaya dön (${previousLabel})`}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 ${
              isRizesporTheme
                ? 'border-white/30 bg-white/14 text-white hover:bg-white/24 hover:border-[#86EFAC]/80 hover:text-[#86EFAC] focus-visible:ring-[#86EFAC]'
                : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:bg-[#FFF7ED] hover:border-[#FED7AA] hover:text-[#EA580C] focus-visible:ring-[#EA580C]'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Geri Dön</span>
          </button>

          <span
            aria-hidden="true"
            className={`hidden sm:block h-4 w-px shrink-0 ${
              isRizesporTheme ? 'bg-white/25' : 'bg-[#E2E8F0]'
            }`}
          />

          <nav
            aria-label="Sayfa yolu"
            className={`flex flex-wrap items-center gap-1 text-xs min-w-0 flex-1 ${
              isRizesporTheme ? 'text-white/80' : 'text-[#64748B]'
            }`}
          >
            {crumbs.map((crumb, idx) => (
              <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1 min-w-0">
                {idx > 0 && (
                  <ChevronRight
                    aria-hidden="true"
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isRizesporTheme ? 'text-white/45' : 'text-[#94A3B8]'
                    }`}
                  />
                )}
                {crumb.current || !crumb.onClick ? (
                  <span
                    aria-current={crumb.current ? 'page' : undefined}
                    className={`truncate max-w-[200px] sm:max-w-[340px] ${
                      isRizesporTheme ? 'font-semibold text-white' : 'font-medium text-[#0F172A]'
                    }`}
                  >
                    {crumb.label}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={crumb.onClick}
                    className={`inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      isRizesporTheme ? 'hover:text-[#86EFAC]' : 'hover:text-[#EA580C]'
                    }`}
                  >
                    {idx === 0 && <Home className="w-3 h-3 shrink-0" />}
                    <span>{crumb.label}</span>
                  </button>
                )}
              </span>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
