interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showTagline?: boolean;
  className?: string;
}

/**
 * Custom emblem for Rizeden.net uniting a rising Rize tea leaf,
 * layered Kaçkar mountain ridges, and terraced valley curves.
 */
export function RizedenMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Distant Kaçkar peak silhouette */}
      <path
        d="M5.5 22.5L11.2 13.8L15.4 19.6"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Sculpted Rize tea leaf rising from the terrace */}
      <path
        d="M17.2 20.8C16.2 14.9 19.5 8.8 25.8 6.8C26.4 13.2 23.1 19.1 17.2 20.8Z"
        fill="currentColor"
        fillOpacity="0.96"
      />
      {/* Leaf central vein cut */}
      <path
        d="M18.3 19.7C20.2 16.4 22.1 13.4 24.4 9.9"
        stroke="#EA580C"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Sweeping foreground tea terrace & Black Sea wave */}
      <path
        d="M5.5 23.6C10.5 20.5 16.2 20.5 21.2 22.8C23.1 23.7 25 23.9 26.5 23.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      {/* Lower terrace arc */}
      <path
        d="M9 26.6C13.6 24.8 18.6 24.8 23.2 26.6"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function BrandLogo({ size = 'md', showTagline = false, className = '' }: BrandLogoProps) {
  const badgeClasses =
    size === 'lg'
      ? 'w-10 h-10 rounded-[13px]'
      : size === 'sm'
        ? 'w-8 h-8 rounded-[10px]'
        : 'w-9 h-9 rounded-[11px]';

  const markClasses =
    size === 'lg' ? 'w-6 h-6' : size === 'sm' ? 'w-[18px] h-[18px]' : 'w-[22px] h-[22px]';

  const textClasses =
    size === 'lg'
      ? 'text-[22px]'
      : size === 'sm'
        ? 'text-[17px]'
        : 'text-[19px] md:text-[21px]';

  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <span
        aria-hidden="true"
        className={`${badgeClasses} relative bg-gradient-to-br from-[#FB923C] via-[#EA580C] to-[#C2410C] text-white flex items-center justify-center shadow-[0_4px_12px_-3px_rgba(234,88,12,0.5),inset_0_1px_0_rgba(255,255,255,0.34)] transition-transform duration-200 group-hover:scale-[1.04] ring-1 ring-inset ring-white/15`}
      >
        <RizedenMark className={markClasses} />
      </span>

      {showTagline ? (
        <span className="flex flex-col items-start leading-none text-left">
          <span className={`font-display ${textClasses} font-bold tracking-[-0.03em] text-[#0F172A]`}>
            Rizeden
            <span className="font-semibold tracking-[-0.02em] text-[#EA580C]">.net</span>
          </span>
          <span className="text-[11px] font-medium text-[#64748B] mt-1 tracking-[0.01em]">
            Rize’den Sofranıza
          </span>
        </span>
      ) : (
        <span className={`font-display ${textClasses} font-bold tracking-[-0.03em] text-[#0F172A]`}>
          Rizeden
          <span className="font-semibold tracking-[-0.02em] text-[#EA580C]">.net</span>
        </span>
      )}
    </span>
  );
}
