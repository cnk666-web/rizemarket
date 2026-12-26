import { useEffect, useRef, useState } from 'react';
import { Eye, Flame } from 'lucide-react';
import { useLiveViewerState, type LiveViewerProductHint } from '../lib/liveViewers';

export type LiveViewersVariant = 'detail' | 'row' | 'card';
export type LiveViewersTone = 'default' | 'rizespor' | 'dark' | 'rose';

interface LiveViewersIndicatorProps {
  product: LiveViewerProductHint;
  variant?: LiveViewersVariant;
  tone?: LiveViewersTone;
  priority?: boolean;
  className?: string;
}

export function LiveViewersIndicator({
  product,
  variant = 'card',
  tone = 'default',
  priority = false,
  className = '',
}: LiveViewersIndicatorProps) {
  const { count, delta } = useLiveViewerState(product, { priority });
  const [pulsePhase, setPulsePhase] = useState<'idle' | 'up' | 'down'>('idle');
  const prevCountRef = useRef(count);

  useEffect(() => {
    if (prevCountRef.current === count) return;
    const direction: 'up' | 'down' = count > prevCountRef.current ? 'up' : 'down';
    prevCountRef.current = count;
    setPulsePhase(direction);

    const timer = window.setTimeout(() => {
      setPulsePhase('idle');
    }, 340);
    return () => window.clearTimeout(timer);
  }, [count]);

  const isQuiet = count <= 1;
  const isHot = count >= 15;
  const isDarkSurface = tone === 'rizespor' || tone === 'dark';

  // Restraint-driven visual hierarchy:
  // - 0–1 viewers: calm muted neutral (no hype)
  // - 2–14 viewers: legible editorial charcoal / soft light
  // - 15+ viewers: warm brand terracotta / golden highlight
  const textColor = isQuiet
    ? isDarkSurface
      ? 'text-white/55'
      : 'text-[#94A3B8] dark:text-[#64748B]'
    : isHot
      ? isDarkSurface
        ? 'text-[#FDE68A]'
        : tone === 'rose'
          ? 'text-[#BE123C] dark:text-[#FDA4AF]'
          : 'text-[#EA580C] dark:text-[#FB923C]'
      : isDarkSurface
        ? 'text-white/85'
        : 'text-[#475569] dark:text-[#CBD5E1]';

  const numberColor = isQuiet
    ? isDarkSurface
      ? 'text-white/75'
      : 'text-[#64748B] dark:text-[#94A3B8]'
    : isHot
      ? isDarkSurface
        ? 'text-[#FEF08A]'
        : tone === 'rose'
          ? 'text-[#BE123C] dark:text-[#FDA4AF]'
          : 'text-[#EA580C] dark:text-[#FB923C]'
      : isDarkSurface
        ? 'text-white'
        : 'text-[#0F172A] dark:text-[#F8FAFC]';

  // Compositor-only subtle settle motion (<= 200ms feel) when count shifts
  const numberMotionClass =
    pulsePhase === 'up'
      ? 'translate-y-[-1px] opacity-100'
      : pulsePhase === 'down'
        ? 'translate-y-[1px] opacity-85'
        : 'translate-y-0 opacity-100';

  if (variant === 'detail') {
    const Icon = isHot ? Flame : Eye;
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs tabular-nums transition-colors duration-200 ${textColor} ${className}`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0 opacity-85" aria-hidden="true" />
        <span>
          Şu an{' '}
          <strong
            className={`inline-block font-semibold tabular-nums transition-[transform,opacity] duration-200 motion-reduce:transition-none ${numberColor} ${numberMotionClass}`}
          >
            {count} kişi
          </strong>{' '}
          inceliyor
        </span>
        {isHot && (
          <>
            <span aria-hidden="true" className="opacity-45">
              ·
            </span>
            <span className="font-semibold">Yoğun ilgi</span>
          </>
        )}
      </span>
    );
  }

  if (variant === 'row') {
    const Icon = isHot ? Flame : Eye;
    return (
      <span
        className={`inline-flex items-center gap-1.5 text-xs tabular-nums transition-colors duration-200 ${textColor} ${className}`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
        <span>
          <strong
            className={`inline-block font-semibold tabular-nums transition-[transform,opacity] duration-200 motion-reduce:transition-none ${numberColor} ${numberMotionClass}`}
          >
            {count}
          </strong>{' '}
          kişi inceliyor
        </span>
      </span>
    );
  }

  // Compact 'card' variant for storefront & catalog grid cards
  const CardIcon = isHot ? Flame : Eye;
  const titleText =
    delta > 0
      ? `Şu an ${count} kişi inceliyor (+${delta})`
      : `Şu an ${count} kişi bunu inceliyor`;

  return (
    <span
      title={titleText}
      className={`inline-flex items-center gap-1 text-[11px] tabular-nums whitespace-nowrap shrink-0 transition-colors duration-200 ${textColor} ${className}`}
    >
      <CardIcon className="w-3 h-3 shrink-0 opacity-80" aria-hidden="true" />
      <span
        className={`inline-block font-semibold tabular-nums transition-[transform,opacity] duration-200 motion-reduce:transition-none ${numberColor} ${numberMotionClass}`}
      >
        {count}
      </span>
      <span className="hidden sm:inline font-normal">inceliyor</span>
    </span>
  );
}
