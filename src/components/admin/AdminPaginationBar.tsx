import { ChevronLeft, ChevronRight } from 'lucide-react';

interface AdminPaginationBarProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
  itemLabel?: string;
}

export function AdminPaginationBar({
  page,
  pageSize,
  totalItems,
  onPageChange,
  itemLabel = 'kayıt',
}: AdminPaginationBarProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(totalItems, safePage * pageSize);

  const visiblePages: number[] = [];
  if (totalPages <= 5) {
    for (let i = 1; i <= totalPages; i += 1) visiblePages.push(i);
  } else {
    const start = Math.max(1, safePage - 1);
    const end = Math.min(totalPages, safePage + 1);
    visiblePages.push(1);
    if (start > 2) visiblePages.push(-1);
    for (let i = start; i <= end; i += 1) {
      if (i !== 1 && i !== totalPages) visiblePages.push(i);
    }
    if (end < totalPages - 1) visiblePages.push(-2);
    visiblePages.push(totalPages);
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-4 border-t border-[#E2E8F0] text-xs text-[#64748B]">
      <span className="tabular-nums">
        Toplam <strong className="font-semibold text-[#0F172A]">{totalItems}</strong> {itemLabel}
        {totalItems > 0 && ` · ${startIndex}–${endIndex}`}
      </span>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          disabled={safePage <= 1}
          aria-label="Önceki sayfa"
          className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Önceki</span>
        </button>

        {visiblePages.map((num) =>
          num < 0 ? (
            <span key={num} className="px-1.5 text-[#94A3B8]">
              …
            </span>
          ) : (
            <button
              key={num}
              type="button"
              onClick={() => onPageChange(num)}
              className={`h-8 min-w-8 px-2 rounded-lg text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                num === safePage
                  ? 'bg-[#EA580C] text-white border border-[#EA580C]'
                  : 'border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              {num}
            </button>
          ),
        )}

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          disabled={safePage >= totalPages}
          aria-label="Sonraki sayfa"
          className="h-8 px-2.5 inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC] hover:text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="hidden sm:inline">Sonraki</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
