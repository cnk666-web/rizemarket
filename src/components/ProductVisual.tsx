import { useEffect, useState } from 'react';
import { Apple, Coffee, Croissant, Flag, Gift, Package, Wheat } from 'lucide-react';
import type { ProductCategory } from '../types';

export type ProductVisualSize = 'thumb' | 'card' | 'detail' | 'full';

interface ProductVisualProps {
  imageUrl: string;
  svgVariant?: string;
  title: string;
  category: ProductCategory;
  className?: string;
  size?: ProductVisualSize;
  priority?: boolean;
}

const SIZE_INTRINSIC_PX: Record<Exclude<ProductVisualSize, 'full'>, number> = {
  thumb: 112,
  card: 480,
  detail: 720,
};

export function getOptimizedProductImageUrl(
  url: string,
  size: ProductVisualSize = 'card',
): string {
  const clean = url?.trim();
  if (!clean || size === 'full') return clean || '';

  // Static catalog assets in /src/assets/images/<file>
  if (
    clean.startsWith('/src/assets/images/') &&
    !clean.startsWith('/src/assets/images/thumbs/') &&
    !clean.startsWith('/src/assets/images/cards/') &&
    !clean.startsWith('/src/assets/images/detail/')
  ) {
    const filename = clean.slice('/src/assets/images/'.length);
    if (filename && !filename.includes('/')) {
      if (size === 'thumb') {
        return `/src/assets/images/thumbs/${filename}`;
      }
      const stem = filename.replace(/\.[^/.]+$/, '');
      if (size === 'card') {
        return `/src/assets/images/cards/${stem}.webp`;
      }
      if (size === 'detail') {
        return `/src/assets/images/detail/${stem}.webp`;
      }
    }
  }

  // Uploaded product images served by Express with cached on-demand WebP resizing
  if (clean.startsWith('/uploads/products/') && !clean.includes('?')) {
    return `${clean}?size=${size}`;
  }

  return clean;
}

function HammeredCopperSahanPlate() {
  return (
    <div className="w-full h-full bg-[#F1F5F9] flex items-center justify-center p-6">
      <svg
        viewBox="0 0 320 240"
        className="w-full h-full max-w-[270px]"
        role="img"
        aria-label="El Dövmesi Bakır Mıhlama Sahancığı ve Tahta Kaşık"
      >
        <defs>
          <linearGradient id="copperOuter" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8A4B27" />
            <stop offset="30%" stopColor="#C97C4B" />
            <stop offset="55%" stopColor="#DF9B68" />
            <stop offset="85%" stopColor="#A65E33" />
            <stop offset="100%" stopColor="#723B1D" />
          </linearGradient>
          <linearGradient id="tinInside" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#D8D4CC" />
            <stop offset="100%" stopColor="#ABA59B" />
          </linearGradient>
          <linearGradient id="woodBoard" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#8C6A4A" />
            <stop offset="100%" stopColor="#5C422B" />
          </linearGradient>
        </defs>

        {/* Warm wooden board */}
        <polygon points="32,166 288,166 306,198 14,198" fill="url(#woodBoard)" />
        <rect x="14" y="198" width="292" height="12" fill="#46311F" />
        {/* Pan shadow */}
        <ellipse cx="160" cy="176" rx="88" ry="12" fill="#0F172A" opacity="0.22" />

        {/* Brass handles */}
        <path
          d="M 80 124 C 46 112, 46 142, 82 140"
          fill="none"
          stroke="#B58E47"
          strokeWidth="6.5"
          strokeLinecap="round"
        />
        <path
          d="M 240 124 C 274 112, 274 142, 238 140"
          fill="none"
          stroke="#B58E47"
          strokeWidth="6.5"
          strokeLinecap="round"
        />

        {/* Copper body */}
        <path
          d="M 78 118 L 86 164 C 86 176, 234 176, 234 164 L 242 118 Z"
          fill="url(#copperOuter)"
        />
        {/* Subtle hammered dimples */}
        <g fill="#FFF5E6" opacity="0.16">
          <ellipse cx="110" cy="142" rx="8" ry="5" />
          <ellipse cx="136" cy="148" rx="9" ry="5" />
          <ellipse cx="166" cy="144" rx="10" ry="5.5" />
          <ellipse cx="196" cy="147" rx="8.5" ry="5" />
          <ellipse cx="218" cy="138" rx="7" ry="4" />
        </g>

        {/* Tinned rim & interior */}
        <ellipse cx="160" cy="118" rx="82" ry="20" fill="#B66B3E" />
        <ellipse cx="160" cy="118" rx="75" ry="16" fill="url(#tinInside)" />
        {/* Warm golden melted cheese glow hint inside */}
        <ellipse cx="160" cy="121" rx="56" ry="9" fill="#E3C37A" opacity="0.5" />

        {/* Boxwood (şimşir) wooden spoon resting */}
        <g transform="rotate(-14 195 100)">
          <rect x="135" y="92" width="126" height="8" rx="4" fill="#C49A64" stroke="#8C6738" strokeWidth="0.8" />
          <ellipse cx="128" cy="96" rx="22" ry="11" fill="#CFA66E" stroke="#8C6738" strokeWidth="0.8" />
        </g>
      </svg>
    </div>
  );
}

function CategoryFallback({ title, category }: { title: string; category: ProductCategory }) {
  const Icon =
    category === 'Rize Çayı'
      ? Coffee
      : category === 'Hediyelik Eşya'
        ? Gift
        : category === 'Taze Meyve'
          ? Apple
          : category === 'Rizespor'
            ? Flag
            : category === 'Yöresel Tatlı & Fırın'
              ? Croissant
              : category === 'Bal & Kahvaltılık' || category === 'Yöresel Kiler & Turşu'
                ? Wheat
                : Package;

  return (
    <div className="w-full h-full bg-[#F1F5F9] flex flex-col items-center justify-center p-6 text-center select-none">
      <div className="w-12 h-12 border border-[#CBD5E1] bg-[#F8FAFC] flex items-center justify-center mb-3 text-[#EA580C]">
        <Icon className="w-5 h-5 stroke-[1.5]" />
      </div>
      <span className="text-xs text-[#475569] tracking-wide mb-1">{category}</span>
      <span className="text-sm font-medium text-[#0F172A] max-w-[200px] leading-snug">{title}</span>
    </div>
  );
}

export function ProductVisual({
  imageUrl,
  svgVariant,
  title,
  category,
  className = '',
  size = 'card',
  priority = false,
}: ProductVisualProps) {
  const preferredUrl = getOptimizedProductImageUrl(imageUrl, size);
  const [activeSrc, setActiveSrc] = useState(preferredUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(getOptimizedProductImageUrl(imageUrl, size));
    setImgFailed(false);
  }, [imageUrl, size]);

  if (svgVariant === 'copper-sahan') {
    return (
      <div className={`overflow-hidden bg-[#F1F5F9] ${className}`}>
        <HammeredCopperSahanPlate />
      </div>
    );
  }

  if (!activeSrc || imgFailed) {
    return (
      <div className={`overflow-hidden bg-[#F1F5F9] ${className}`}>
        <CategoryFallback title={title} category={category} />
      </div>
    );
  }

  const intrinsicPx = size !== 'full' ? SIZE_INTRINSIC_PX[size] : undefined;

  return (
    <div className={`overflow-hidden bg-[#F1F5F9] ${className}`}>
      <img
        src={activeSrc}
        alt={title}
        width={intrinsicPx}
        height={intrinsicPx}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => {
          if (imageUrl && activeSrc !== imageUrl) {
            setActiveSrc(imageUrl);
          } else {
            setImgFailed(true);
          }
        }}
        className="w-full h-full object-cover transition-[filter] duration-200 group-hover:brightness-[1.03]"
      />
    </div>
  );
}
