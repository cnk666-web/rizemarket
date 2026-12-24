import { useEffect, useState } from 'react';
import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  PackageCheck,
  ShieldCheck,
  Snowflake,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import type { ProductCategory } from '../types';

export interface BannerSlide {
  id: number;
  kicker: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  icon: LucideIcon;
  actionType: 'scroll' | 'product' | 'category' | 'advisor';
  targetId?: string;
  targetCategory?: ProductCategory;
}

const SLIDES: BannerSlide[] = [
  {
    id: 1,
    kicker: 'Rize Yaylalarından · %100 Doğal',
    title: '%100 Doğal, Katkısız Üretim',
    subtitle:
      'Anzer yayla balı, köy tereyağı, kolot peyniri ve ilk hasat çay doğrudan Rize üreticisinden sofranıza.',
    imageUrl: '/src/assets/images/hero_rize_terraces_1798097706342.jpg',
    ctaLabel: 'Ürünleri Keşfet',
    icon: BadgeCheck,
    actionType: 'scroll',
  },
  {
    id: 2,
    kicker: 'Taze Teslimat · Soğuk Zincir',
    title: 'Peynir ve Tereyağında Soğuk Zincir',
    subtitle:
      'Tüm süt ürünleri özel yalıtımlı kutuda ve buz akülü paketleme ile tazeliğini koruyarak kapınıza ulaşır.',
    imageUrl: '/src/assets/images/banner_cold_chain_1798115928316.jpg',
    ctaLabel: 'Peynir & Tereyağı',
    icon: Snowflake,
    actionType: 'category',
    targetCategory: 'Peynir & Tereyağı',
  },
  {
    id: 3,
    kicker: 'Ücretsiz Kargo · ₺1.500 ve Üzeri',
    title: '₺1.500+ Tüm Siparişlerde Ücretsiz Kargo',
    subtitle:
      'Türkiye’nin dört bir yanına özenle hazırlanmış, darbe korumalı ve hızlı kargo avantajı.',
    imageUrl: '/src/assets/images/banner_free_shipping_1798115927099.jpg',
    ctaLabel: 'Alışverişe Başla',
    icon: Truck,
    actionType: 'scroll',
  },
  {
    id: 4,
    kicker: 'Güvenli Alışveriş · 256-bit SSL',
    title: '256-bit SSL ile Güvenli Ödeme',
    subtitle:
      'Kredi kartı veya kapıda ödeme seçenekleriyle şifreli, şeffaf ve güvenli sipariş deneyimi.',
    imageUrl: '/src/assets/images/banner_secure_shopping_1798115927164.jpg',
    ctaLabel: 'Ürünleri İncele',
    icon: ShieldCheck,
    actionType: 'scroll',
  },
  {
    id: 5,
    kicker: 'Özenli Paketleme · Aynı Gün Hazırlık',
    title: 'Rize’den Taze ve Özenli Paketleme',
    subtitle:
      'Siparişleriniz Rize’de günlük hazırlanır; hediyelik ürünleriniz koruyucu özel kutusunda gönderilir.',
    imageUrl: '/src/assets/images/banner_fresh_packing_clean_1798115942466.jpg',
    ctaLabel: 'Hediyelikleri Gör',
    icon: PackageCheck,
    actionType: 'category',
    targetCategory: 'Hediyelik Eşya',
  },
];

interface HeroBannerCarouselProps {
  onSlideAction: (slide: BannerSlide) => void;
}

export function HeroBannerCarousel({ onSlideAction }: HeroBannerCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (paused || prefersReduced) return;

    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [paused]);

  function goPrev() {
    setActiveIndex((prev) => (prev - 1 + SLIDES.length) % SLIDES.length);
  }

  function goNext() {
    setActiveIndex((prev) => (prev + 1) % SLIDES.length);
  }

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#0F172A]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      aria-roledescription="carousel"
      aria-label="Güven ve teslimat avantajlarımız"
    >
      {/* Horizontal sliding track (compositor-only transform) */}
      <div
        className="flex transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
        style={{ transform: `translateX(-${activeIndex * 100}%)` }}
      >
        {SLIDES.map((slide) => {
          const Icon = slide.icon;
          return (
            <div
              key={slide.id}
              className="relative w-full shrink-0 h-[240px] sm:h-[265px] lg:h-[295px]"
            >
              <img
                src={slide.imageUrl}
                alt={slide.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              {/* Measured contrast scrim for legible typography across light and dark photos */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-[#0F172A]/90 via-[#0F172A]/62 to-[#0F172A]/12"
              />
              <div className="absolute inset-0 flex items-center pb-11">
                <div className="px-6 sm:px-10 md:px-14 max-w-2xl space-y-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#DBEAFE] tracking-wide">
                    <Icon className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                    <span>{slide.kicker}</span>
                  </p>
                  <h1 className="font-display text-[clamp(1.35rem,2.6vw,2.15rem)] font-medium leading-[1.12] text-[#FFFFFF]">
                    {slide.title}
                  </h1>
                  <p className="text-xs sm:text-sm text-[#E2E8F0] leading-snug max-w-lg line-clamp-2">
                    {slide.subtitle}
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onSlideAction(slide)}
                      className="btn-primary px-5 py-2.5 text-xs sm:text-sm whitespace-nowrap"
                    >
                      {slide.ctaLabel}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Left / Right arrows */}
      <button
        type="button"
        onClick={goPrev}
        aria-label="Önceki slayt"
        className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 backdrop-blur-md border border-white/25 hover:bg-white/25 text-[#FFFFFF] items-center justify-center transition-all cursor-pointer active:scale-95"
      >
        <ChevronLeft className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={goNext}
        aria-label="Sonraki slayt"
        className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/15 backdrop-blur-md border border-white/25 hover:bg-white/25 text-[#FFFFFF] items-center justify-center transition-all cursor-pointer active:scale-95"
      >
        <ChevronRight className="w-5 h-5" />
      </button>

      {/* Numbered 1 2 3 4 5 slide bar */}
      <div className="absolute bottom-4 left-6 sm:left-10 md:left-14 flex items-center gap-1.5">
        {SLIDES.map((slide, idx) => {
          const isCurrent = idx === activeIndex;
          return (
            <button
              key={slide.id}
              type="button"
              onClick={() => setActiveIndex(idx)}
              aria-label={`${slide.id}. slayt: ${slide.title}`}
              aria-current={isCurrent ? 'true' : undefined}
              className={`w-9 h-9 rounded-lg text-xs font-semibold tabular-nums transition-all cursor-pointer border active:scale-95 ${
                isCurrent
                  ? 'keep-light bg-[#FFFFFF] text-[#0F172A] border-[#FFFFFF] shadow-sm'
                  : 'bg-[#0F172A]/45 backdrop-blur-md text-[#FFFFFF] border-white/30 hover:bg-white/20'
              }`}
            >
              {slide.id}
            </button>
          );
        })}
      </div>
    </div>
  );
}
