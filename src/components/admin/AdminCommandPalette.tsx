import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Package,
  Search,
  ShoppingBag,
  Tags,
  Compass,
  X,
} from 'lucide-react';
import type { AdminRole, AdminSection, CategoryRecord, OrderRecord, Product } from '../../types';
import { formatTRY } from '../../lib/firebase';
import { canAccessAdminSection } from '../../lib/validation';

interface AdminCommandPaletteProps {
  open: boolean;
  adminRole: AdminRole;
  products: Product[];
  orders: OrderRecord[];
  categories: CategoryRecord[];
  sectionLabels: Array<{ id: AdminSection; label: string; subtitle: string }>;
  onClose: () => void;
  onNavigateSection: (section: AdminSection) => void;
  onSelectProduct: (product: Product) => void;
  onSelectOrder: (orderId: string) => void;
}

interface PaletteResult {
  key: string;
  group: 'Bölümler' | 'Siparişler' | 'Ürünler' | 'Kategoriler';
  title: string;
  subtitle: string;
  meta?: string;
  onSelect: () => void;
}

export function AdminCommandPalette({
  open,
  adminRole,
  products,
  orders,
  categories,
  sectionLabels,
  onClose,
  onNavigateSection,
  onSelectProduct,
  onSelectOrder,
}: AdminCommandPaletteProps) {
  const [queryText, setQueryText] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQueryText('');
    setActiveIdx(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(timer);
  }, [open]);

  const results = useMemo<PaletteResult[]>(() => {
    const q = queryText.trim().toLocaleLowerCase('tr-TR');
    const items: PaletteResult[] = [];

    const allowedSections = sectionLabels.filter((s) => canAccessAdminSection(adminRole, s.id));
    for (const s of allowedSections) {
      if (!q || `${s.label} ${s.subtitle}`.toLocaleLowerCase('tr-TR').includes(q)) {
        items.push({
          key: `sec-${s.id}`,
          group: 'Bölümler',
          title: s.label,
          subtitle: s.subtitle,
          onSelect: () => {
            onNavigateSection(s.id);
            onClose();
          },
        });
      }
    }

    if (canAccessAdminSection(adminRole, 'orders')) {
      const matchedOrders = orders
        .filter((o) => {
          if (!q) return false;
          return `${o.orderNumber} ${o.trackingCode || ''} ${o.customerName} ${o.shippingCity} ${o.customerPhone}`
            .toLocaleLowerCase('tr-TR')
            .includes(q);
        })
        .slice(0, 6);

      for (const o of matchedOrders) {
        items.push({
          key: `ord-${o.id}`,
          group: 'Siparişler',
          title: `${o.orderNumber} · ${o.customerName}`,
          subtitle: `${o.shippingCity} · ${o.status}${o.trackingCode ? ` · ${o.trackingCode}` : ''}`,
          meta: formatTRY(o.total),
          onSelect: () => {
            onSelectOrder(o.id);
            onClose();
          },
        });
      }
    }

    if (canAccessAdminSection(adminRole, 'products')) {
      const matchedProducts = products
        .filter((p) => {
          if (!q) return false;
          return `${p.title} ${p.sku} ${p.barcode || ''} ${p.category}`
            .toLocaleLowerCase('tr-TR')
            .includes(q);
        })
        .slice(0, 8);

      for (const p of matchedProducts) {
        items.push({
          key: `prd-${p.id}`,
          group: 'Ürünler',
          title: p.title,
          subtitle: `${p.sku} · ${p.category} · Stok: ${p.stock}`,
          meta: formatTRY(p.price),
          onSelect: () => {
            onSelectProduct(p);
            onClose();
          },
        });
      }
    }

    if (canAccessAdminSection(adminRole, 'categories') && q) {
      const matchedCats = categories
        .filter((c) => `${c.name} ${c.subtitle}`.toLocaleLowerCase('tr-TR').includes(q))
        .slice(0, 4);
      for (const c of matchedCats) {
        items.push({
          key: `cat-${c.id}`,
          group: 'Kategoriler',
          title: c.name,
          subtitle: c.subtitle || 'Kategori yönetimi',
          onSelect: () => {
            onNavigateSection('categories');
            onClose();
          },
        });
      }
    }

    return items.slice(0, 18);
  }, [
    queryText,
    adminRole,
    sectionLabels,
    orders,
    products,
    categories,
    onNavigateSection,
    onSelectOrder,
    onSelectProduct,
    onClose,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [queryText]);

  if (!open) return null;

  const safeIdx = Math.min(activeIdx, Math.max(0, results.length - 1));

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((prev) =>
        results.length > 0 ? (prev - 1 + results.length) % results.length : 0,
      );
    } else if (e.key === 'Enter' && results[safeIdx]) {
      e.preventDefault();
      results[safeIdx].onSelect();
    }
  }

  function renderIcon(group: PaletteResult['group']) {
    switch (group) {
      case 'Siparişler':
        return <ShoppingBag className="w-4 h-4 text-[#EA580C] shrink-0" />;
      case 'Ürünler':
        return <Package className="w-4 h-4 text-[#475569] shrink-0" />;
      case 'Kategoriler':
        return <Tags className="w-4 h-4 text-[#475569] shrink-0" />;
      default:
        return <Compass className="w-4 h-4 text-[#64748B] shrink-0" />;
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-[#0F172A]/50 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Hızlı Arama"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden shadow-xl"
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E2E8F0]">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Sipariş no, müşteri, ürün, SKU veya bölüm ara..."
            className="flex-1 min-w-0 bg-transparent text-sm text-[#0F172A] placeholder:text-[#64748B] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Hızlı aramayı kapat"
            className="p-1 rounded-lg text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[400px] overflow-y-auto divide-y divide-[#E2E8F0]">
          {results.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-[#64748B]">
              “{queryText}” için eşleşen kayıt bulunamadı.
            </div>
          ) : (
            results.map((item, idx) => {
              const selected = idx === safeIdx;
              return (
                <button
                  key={item.key}
                  type="button"
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.onSelect}
                  className={`w-full px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                    selected ? 'bg-[#FFF7ED]' : 'bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {renderIcon(item.group)}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F172A] truncate">{item.title}</p>
                      <p className="text-[11px] text-[#64748B] truncate">
                        {item.group} · {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.meta && (
                      <span className="font-mono text-xs font-semibold tabular-nums text-[#0F172A]">
                        {item.meta}
                      </span>
                    )}
                    <ArrowRight
                      className={`w-3.5 h-3.5 ${selected ? 'text-[#EA580C]' : 'text-[#CBD5E1]'}`}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-[#E2E8F0] flex items-center justify-between text-[11px] text-[#64748B]">
          <span>↑↓ gezin · Enter ile git · Esc kapat</span>
          <span className="font-mono">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
