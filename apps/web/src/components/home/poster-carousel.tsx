'use client';

import * as React from 'react';
import {
  CaretLeft,
  CaretRight,
  Crown,
  Drop,
  Racquet,
} from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

interface PosterSlide {
  id: string;
  image: string;
  badge: string;
  title: string;
  subtitle: string;
  perk: string;
  icon: 'standard' | 'vip' | 'luxury';
}

const SLIDES: PosterSlide[] = [
  {
    id: 'standard',
    image: '/images/poster-1.jpg',
    badge: '3 Sân Thường • Ngoài trời chuẩn USAPA',
    title: 'Năng Lượng Thi Đấu Ngoài Trời Chuẩn USAPA',
    subtitle:
      'Mặt sân acrylic độ bám cao, không gian thoáng đãng cho những pha dink & smash bùng nổ.',
    perk: 'Giá chỉ từ 160.000đ/giờ',
    icon: 'standard',
  },
  {
    id: 'vip',
    image: '/images/poster-2.jpg',
    badge: '3 Sân Hạng VIP • Mái che LED chống chói',
    title: 'Sân Hạng VIP — Chơi Mọi Thời Tiết',
    subtitle:
      'Hệ thống mái che cao cấp cùng đèn LED chuẩn thi đấu quốc tế, thoải mái giao lưu cả ngày lẫn tối.',
    perk: 'Phục vụ nước uống miễn phí',
    icon: 'vip',
  },
  {
    id: 'luxury',
    image: '/images/poster-3.jpg',
    badge: '3 Sân Hạng Luxury • Trong nhà điều hòa',
    title: 'Trải Nghiệm Đẳng Cấp Hạng Luxury',
    subtitle:
      'Không gian sân trong nhà điều hòa mát lạnh, khu vực lounge thư giãn riêng biệt cho nhóm bạn & đối tác.',
    perk: 'Phục vụ nước uống & trái cây tươi',
    icon: 'luxury',
  },
];

function SlideIcon({ kind }: { kind: PosterSlide['icon'] }) {
  if (kind === 'vip') {
    return <Drop size={14} weight="fill" aria-hidden="true" />;
  }
  if (kind === 'luxury') {
    return <Crown size={14} weight="fill" aria-hidden="true" />;
  }
  return <Racquet size={14} weight="fill" aria-hidden="true" />;
}

export function PosterCarousel() {
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [dragOffsetPx, setDragOffsetPx] = React.useState(0);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isPaused, setIsPaused] = React.useState(false);
  const [carFacingLeft, setCarFacingLeft] = React.useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = React.useState(false);

  const containerRef = React.useRef<HTMLDivElement>(null);
  const pointerStartXRef = React.useRef<number | null>(null);
  const lastDragXRef = React.useRef<number>(0);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const goToSlide = React.useCallback(
    (nextIndex: number) => {
      const wrapped = (nextIndex + SLIDES.length) % SLIDES.length;
      if (wrapped !== activeIndex) {
        setCarFacingLeft(wrapped < activeIndex);
        setActiveIndex(wrapped);
      }
    },
    [activeIndex],
  );

  React.useEffect(() => {
    if (isPaused || isDragging || prefersReducedMotion) return;
    const timer = setInterval(() => {
      setActiveIndex((prev) => {
        const next = (prev + 1) % SLIDES.length;
        setCarFacingLeft(next < prev);
        return next;
      });
    }, 5500);
    return () => clearInterval(timer);
  }, [isPaused, isDragging, prefersReducedMotion]);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    if ((event.target as HTMLElement).closest('button')) return;
    pointerStartXRef.current = event.clientX;
    lastDragXRef.current = event.clientX;
    setIsDragging(true);
    setDragOffsetPx(0);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>): void {
    if (!isDragging || pointerStartXRef.current === null) return;
    const deltaX = event.clientX - pointerStartXRef.current;
    const stepDelta = event.clientX - lastDragXRef.current;
    if (Math.abs(stepDelta) > 2) {
      // Dragging left moves to next slide (car drives right); dragging right moves to prev slide (car drives left)
      setCarFacingLeft(stepDelta > 0);
      lastDragXRef.current = event.clientX;
    }
    setDragOffsetPx(deltaX);
  }

  function finishDrag(): void {
    if (!isDragging) return;
    const threshold = 55;
    if (dragOffsetPx <= -threshold) {
      goToSlide(activeIndex + 1);
    } else if (dragOffsetPx >= threshold) {
      goToSlide(activeIndex - 1);
    }
    setIsDragging(false);
    setDragOffsetPx(0);
    pointerStartXRef.current = null;
  }

  const containerWidth = containerRef.current?.clientWidth || 1000;
  const dragRatio = isDragging ? -dragOffsetPx / containerWidth : 0;
  const rawProgress = (activeIndex + dragRatio) / (SLIDES.length - 1);
  const clampedProgress = Math.max(0, Math.min(1, rawProgress));
  // Car travels between 4% and 84% of the road width
  const carLeftPercent = 4 + clampedProgress * 80;

  return (
    <section
      aria-label="Poster giới thiệu 3 hạng sân PickleSlot"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      className="relative overflow-hidden rounded-3xl border border-border bg-card shadow-soft"
    >
      {/* Draggable Slide Viewport */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        className={cn(
          'relative aspect-[16/9] w-full select-none overflow-hidden sm:aspect-[21/9] lg:aspect-[24/9]',
          isDragging ? 'cursor-grabbing' : 'cursor-grab',
        )}
        style={{ touchAction: 'pan-y' }}
      >
        <div
          className={cn(
            'flex h-full w-full',
            !isDragging && !prefersReducedMotion
              ? 'transition-transform duration-500 ease-out'
              : '',
          )}
          style={{
            transform: `translate3d(calc(${-activeIndex * 100}% + ${dragOffsetPx}px), 0, 0)`,
          }}
        >
          {SLIDES.map((slide) => (
            <div
              key={slide.id}
              className="relative h-full w-full shrink-0 overflow-hidden"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={slide.image}
                alt={slide.title}
                draggable={false}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-[#052E16]/90 via-[#052E16]/55 to-transparent" />
              <div className="absolute inset-0 flex flex-col justify-center p-5 sm:p-8 lg:p-12">
                <div className="max-w-xl space-y-2.5 text-white">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-[#16A34A]/90 px-3 py-1 text-xs font-semibold text-white shadow-sm backdrop-blur-sm">
                    <SlideIcon kind={slide.icon} />
                    <span>{slide.badge}</span>
                  </span>
                  <h2 className="font-heading text-2xl font-bold leading-tight tracking-tight text-white drop-shadow sm:text-3xl lg:text-4xl">
                    {slide.title}
                  </h2>
                  <p className="hidden text-sm leading-relaxed text-white/90 sm:block">
                    {slide.subtitle}
                  </p>
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1.5 rounded-xl bg-white/95 px-3 py-1.5 text-xs font-bold text-[#166534] shadow-sm">
                      <SlideIcon kind={slide.icon} />
                      <span>{slide.perk}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Prev / Next Arrows */}
        <button
          type="button"
          onClick={() => goToSlide(activeIndex - 1)}
          aria-label="Poster trước"
          className="absolute left-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-[#15803D]"
        >
          <CaretLeft size={20} weight="bold" />
        </button>
        <button
          type="button"
          onClick={() => goToSlide(activeIndex + 1)}
          aria-label="Poster tiếp theo"
          className="absolute right-3 top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-white/30 bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-[#15803D]"
        >
          <CaretRight size={20} weight="bold" />
        </button>

        {/* Dot Indicators */}
        <div className="absolute bottom-3 right-4 z-10 flex items-center gap-1.5">
          {SLIDES.map((slide, idx) => (
            <button
              key={slide.id}
              type="button"
              onClick={() => goToSlide(idx)}
              aria-label={`Chuyển đến ${slide.badge}`}
              aria-current={idx === activeIndex ? 'true' : undefined}
              className={cn(
                'h-2.5 rounded-full transition-all',
                idx === activeIndex
                  ? 'w-7 bg-[#22C55E]'
                  : 'w-2.5 bg-white/60 hover:bg-white',
              )}
            />
          ))}
        </div>
      </div>

      {/* Moving Car Road Track Strip */}
      <div
        aria-hidden="true"
        className="relative flex h-11 items-center overflow-hidden border-t border-border bg-gradient-to-r from-[#ECFDF5] via-[#DCFCE7] to-[#ECFDF5] px-4 dark:from-[#0A1C13] dark:via-[#112A1D] dark:to-[#0A1C13]"
      >
        {/* Dashed road centerline */}
        <div className="pointer-events-none absolute inset-x-4 top-1/2 h-[2px] -translate-y-1/2 border-t-2 border-dashed border-primary/35" />

        {/* Slide milestones */}
        <div className="pointer-events-none relative flex w-full items-center justify-between text-[10px] font-bold uppercase tracking-wider text-primary-hover/70 dark:text-primary/70">
          <span>Sân Thường</span>
          <span>Sân VIP</span>
          <span>Sân Luxury</span>
        </div>

        {/* Animated Sporty Green & White Car SVG */}
        <div
          className={cn(
            'pointer-events-none absolute top-1/2 -translate-y-1/2',
            !isDragging && !prefersReducedMotion
              ? 'transition-[left] duration-500 ease-out'
              : '',
          )}
          style={{ left: `${carLeftPercent}%` }}
        >
          <svg
            width="64"
            height="28"
            viewBox="0 0 64 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className={cn(
              'drop-shadow-sm',
              !prefersReducedMotion ? 'transition-transform duration-200' : '',
            )}
            style={{
              transform: carFacingLeft ? 'scaleX(-1)' : 'scaleX(1)',
            }}
          >
            {/* Car Body */}
            <path
              d="M6 18L10 10C11.2 7.6 13.6 6 16.3 6H36.5C39.2 6 41.7 7.4 43.2 9.6L48 14H56C58.8 14 61 16.2 61 19V21C61 22.1 60.1 23 59 23H5C3.9 23 3 22.1 3 21V19.5C3 18.7 4.2 18 6 18Z"
              fill="#16A34A"
            />
            {/* White Racing Stripe */}
            <rect x="8" y="16.5" width="46" height="2.4" rx="1.2" fill="#FFFFFF" />
            {/* Cabin Window */}
            <path
              d="M16.5 8.2H35.5C37.2 8.2 38.8 9.1 39.8 10.5L42.2 13.5H13.2L15.1 9.5C15.5 8.7 16 8.2 16.5 8.2Z"
              fill="#DCFCE7"
            />
            {/* Headlight */}
            <rect x="56.5" y="16" width="3.5" height="2.5" rx="1" fill="#FEF08A" />
            {/* Wheels */}
            <circle cx="16" cy="22.5" r="4.5" fill="#0F172A" />
            <circle cx="16" cy="22.5" r="2" fill="#FFFFFF" />
            <circle cx="48" cy="22.5" r="4.5" fill="#0F172A" />
            <circle cx="48" cy="22.5" r="2" fill="#FFFFFF" />
          </svg>
        </div>
      </div>
    </section>
  );
}
