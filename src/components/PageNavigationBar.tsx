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
  previousLabel: string;
  onBack: () => void;
  onGoHome: () => void;
  onOpenCatalog: (category: 'Tümü' | ProductCategory) => void;
}

export function PageNavigationBar({
  activeView,
  selectedCategory,
  activeProduct,
  previousLabel,
  onBack,
  onGoHome,
  onOpenCatalog,
}: PageNavigationBarProps) {
  if (activeView === 'store') return null;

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
  }

  return (
    <div className={`${maxWidthClass} mx-auto pt-3.5 md:pt-5 pb-0`}>
      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Geri dön: ${previousLabel}`}
          title={`Önceki sayfaya dön (${previousLabel})`}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#0F172A] hover:bg-[#EFF6FF] hover:border-[#DBEAFE] hover:text-[#1D4ED8] transition-colors cursor-pointer shrink-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Geri Dön</span>
        </button>

        <span aria-hidden="true" className="hidden sm:block h-4 w-px bg-[#E2E8F0] shrink-0" />

        <nav
          aria-label="Sayfa yolu"
          className="flex flex-wrap items-center gap-1 text-xs text-[#64748B] min-w-0 flex-1"
        >
          {crumbs.map((crumb, idx) => (
            <span key={`${crumb.label}-${idx}`} className="inline-flex items-center gap-1 min-w-0">
              {idx > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-[#94A3B8] shrink-0"
                />
              )}
              {crumb.current || !crumb.onClick ? (
                <span
                  aria-current={crumb.current ? 'page' : undefined}
                  className="font-medium text-[#0F172A] truncate max-w-[200px] sm:max-w-[340px]"
                >
                  {crumb.label}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={crumb.onClick}
                  className="inline-flex items-center gap-1 hover:text-[#1D4ED8] transition-colors cursor-pointer whitespace-nowrap"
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
  );
}
