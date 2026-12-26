import { HandHeart } from 'lucide-react';

interface WomenCraftBadgeProps {
  variant?: 'overlay' | 'inline';
  size?: 'xs' | 'sm';
  className?: string;
}

export function WomenCraftBadge({
  variant = 'overlay',
  size = 'sm',
  className = '',
}: WomenCraftBadgeProps) {
  const isCompact = size === 'xs';

  if (variant === 'inline') {
    return (
      <span
        title="Rize girişimci kadın üreticilerinden doğrudan temin edilen Kadın Emeği ürünü"
        className={`inline-flex items-center gap-1 rounded-md border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] dark:border-[#6B2D3C] dark:bg-[#3A1D25] dark:text-[#FDA4AF] font-semibold leading-none whitespace-nowrap select-none ${
          isCompact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-1 text-[11px]'
        } ${className}`}
      >
        <HandHeart className={isCompact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
        <span>Kadın Emeği</span>
      </span>
    );
  }

  return (
    <span
      title="Rize girişimci kadın üreticilerinden doğrudan temin edilen Kadın Emeği ürünü"
      className={`keep-light inline-flex items-center gap-1 rounded-md bg-gradient-to-r from-[#BE123C]/95 to-[#E11D48]/95 text-[#FFFFFF] border border-white/25 shadow-[0_2px_8px_rgba(190,18,60,0.36)] backdrop-blur-xs font-semibold tracking-tight leading-none whitespace-nowrap pointer-events-none select-none ${
        isCompact ? 'px-1.5 py-0.5 text-[9.5px]' : 'px-2 py-1 text-[10px]'
      } ${className}`}
    >
      <HandHeart className={isCompact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'} />
      <span>Kadın Emeği</span>
    </span>
  );
}
