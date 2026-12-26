import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useTheme, type ThemeMode } from '../lib/theme';

const OPTIONS: { id: ThemeMode; label: string; icon: typeof Sun }[] = [
  { id: 'system', label: 'Sistem', icon: Monitor },
  { id: 'light', label: 'Gündüz', icon: Sun },
  { id: 'dark', label: 'Gece', icon: Moon },
];

export function ThemeToggle() {
  const { mode, systemTheme, resolvedTheme, setMode } = useTheme();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const ActiveIcon = mode === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;
  const activeLabel =
    mode === 'system'
      ? `Tema: Sistem (${systemTheme === 'dark' ? 'Gece' : 'Gündüz'})`
      : mode === 'dark'
        ? 'Tema: Gece'
        : 'Tema: Gündüz';

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={activeLabel}
        title={activeLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        className="w-9 h-9 rounded-full border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:text-[#0F172A] hover:border-[#CBD5E1] shadow-xs flex items-center justify-center cursor-pointer transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EA580C]"
      >
        <ActiveIcon className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Görünüm teması"
          className="absolute right-0 mt-2 w-48 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-1.5 shadow-[0_14px_30px_-10px_rgba(15,23,42,0.22)] z-50"
        >
          {OPTIONS.map((option) => {
            const Icon = option.icon;
            const selected = mode === option.id;
            const sublabel =
              option.id === 'system'
                ? systemTheme === 'dark'
                  ? 'Gece aktif'
                  : 'Gündüz aktif'
                : null;
            return (
              <button
                key={option.id}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setMode(option.id);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer text-left ${
                  selected
                    ? 'bg-[#FFF7ED] text-[#EA580C]'
                    : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="flex flex-col">
                    <span>{option.label}</span>
                    {sublabel && (
                      <span className="text-[10px] font-normal text-[#64748B]">
                        {sublabel}
                      </span>
                    )}
                  </span>
                </span>
                {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ThemeSegmentedControl() {
  const { mode, setMode } = useTheme();

  return (
    <div
      role="radiogroup"
      aria-label="Görünüm teması"
      className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]"
    >
      {OPTIONS.map((option) => {
        const Icon = option.icon;
        const selected = mode === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => setMode(option.id)}
            className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              selected
                ? 'bg-[#FFFFFF] text-[#EA580C] border border-[#E2E8F0] shadow-xs font-semibold'
                : 'text-[#475569] hover:text-[#0F172A] border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" />
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
