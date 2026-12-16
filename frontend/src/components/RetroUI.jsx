import React, { memo, useEffect, useState } from 'react';
import { Check, CheckCheck, Clock } from 'lucide-react';
import { getRetroAvatarBackground } from '../data/themes';

/**
 * Crisp circular white button with 1.5px black ink outline (new-ui-1.jpg & new-ui-2.jpg).
 */
export const RetroCircleButton = memo(function RetroCircleButton({
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      type="button"
      className={`y2k-circle-btn ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

/**
 * Glossy 3D Y2K Pill Button (lime/theme accent or chrome/silver secondary).
 */
export const RetroPillButton = memo(function RetroPillButton({
  variant = 'accent',
  serif = false,
  className = '',
  children,
  ...rest
}) {
  const baseClass =
    variant === 'silver'
      ? 'y2k-pill-silver'
      : variant === 'danger'
      ? 'y2k-pill-danger'
      : 'y2k-pill-accent';

  return (
    <button
      type="button"
      className={`${baseClass} ${serif ? 'y2k-serif-btn' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

/**
 * Glossy circular action orb (floating scroll-to-bottom button, FAB, etc.).
 */
export const RetroOrbButton = memo(function RetroOrbButton({
  className = '',
  children,
  ...rest
}) {
  return (
    <button
      type="button"
      className={`y2k-orb-accent ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
});

/**
 * Glossy circular avatar with crisp 1.5px ink border.
 */
export const RetroAvatar = memo(function RetroAvatar({
  initials,
  seed,
  photoUrl = '',
  alt = '',
  size = 'md',
  className = '',
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [photoUrl]);

  const showImg = Boolean(photoUrl && !imgFailed);
  const sizeClass =
    size === 'xs'
      ? 'w-7 h-7 text-[10px]'
      : size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
      ? 'w-12 h-12 text-sm'
      : size === 'xl'
      ? 'w-20 h-20 text-xl'
      : 'w-10 h-10 text-[13px]';

  return (
    <div
      className={`rounded-full border-[1.5px] border-[#111300] flex items-center justify-center font-extrabold text-[#111300] shrink-0 overflow-hidden select-none ${sizeClass} ${className}`}
      style={showImg ? undefined : { background: getRetroAvatarBackground(seed || initials) }}
    >
      {showImg ? (
        <img
          src={photoUrl}
          alt={alt || initials}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        initials
      )}
    </div>
  );
});

/**
 * Lightweight 4-point Y2K glossy star charm SVG.
 */
export const Y2KSparkle = memo(function Y2KSparkle({
  size = 16,
  fill = 'var(--y2k-badge-bg)',
  className = '',
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`pointer-events-none shrink-0 ${className}`}
    >
      <path
        d="M12 1.8L14.5 9.5L22.2 12L14.5 14.5L12 22.2L9.5 14.5L1.8 12L9.5 9.5L12 1.8Z"
        fill={fill}
        stroke="#111300"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
});

/**
 * Cute mini Y2K puffy cloud SVG charm.
 */
export const Y2KCloudCharm = memo(function Y2KCloudCharm({
  width = 38,
  className = '',
}) {
  return (
    <svg
      aria-hidden="true"
      width={width}
      height={Math.round(width * 0.62)}
      viewBox="0 0 46 28"
      fill="none"
      className={`pointer-events-none shrink-0 ${className}`}
    >
      <path
        d="M12 25H35C39.97 25 44 21.19 44 16.5C44 12.18 40.58 8.62 36.17 8.08C34.86 4.02 30.89 1.5 26.2 1.5C21.02 1.5 16.74 5.05 15.86 9.8C15.27 9.6 14.65 9.5 14 9.5C9.03 9.5 5 13.08 5 17.5C5 21.64 8.13 25 12 25Z"
        fill="#ffffff"
        stroke="#111300"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M14 14.5C15.5 12.8 18 12.2 20 12.8"
        stroke="#111300"
        strokeOpacity="0.2"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
});

/**
 * Cute Y2K glossy heart sticker SVG charm.
 */
export const Y2KHeartCharm = memo(function Y2KHeartCharm({
  size = 18,
  fill = 'var(--y2k-gloss-3)',
  className = '',
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`pointer-events-none shrink-0 ${className}`}
    >
      <path
        d="M12 20.5C12 20.5 3.5 15.2 3.5 9.1C3.5 6.2 5.7 4 8.4 4C10.1 4 11.4 4.9 12 6.1C12.6 4.9 13.9 4 15.6 4C18.3 4 20.5 6.2 20.5 9.1C20.5 15.2 12 20.5 12 20.5Z"
        fill={fill}
        stroke="#111300"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M7.2 8.2C7.4 7.1 8.2 6.4 9.2 6.2"
        stroke="#ffffff"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
});

/**
 * Cute Y2K glossy speech bubble sticker SVG for empty chat states.
 */
export const Y2KEmptyChatSticker = memo(function Y2KEmptyChatSticker({ className = '' }) {
  return (
    <svg
      aria-hidden="true"
      width="74"
      height="62"
      viewBox="0 0 74 62"
      fill="none"
      className={`pointer-events-none shrink-0 ${className}`}
    >
      <rect
        x="8"
        y="12"
        width="54"
        height="36"
        rx="18"
        fill="var(--y2k-gloss-3)"
        stroke="#111300"
        strokeWidth="2"
      />
      <path
        d="M20 47L13 55L28 48"
        fill="var(--y2k-gloss-3)"
        stroke="#111300"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M20 18.5H48"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeOpacity="0.85"
      />
      <circle cx="25" cy="30" r="3" fill="#111300" />
      <circle cx="35" cy="30" r="3" fill="#111300" />
      <circle cx="45" cy="30" r="3" fill="#111300" />
      <path
        d="M62 4L63.8 9.2L69 11L63.8 12.8L62 18L60.2 12.8L55 11L60.2 9.2L62 4Z"
        fill="var(--y2k-badge-bg)"
        stroke="#111300"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
});

/**
 * Subtle ambient Y2K floating charms (pure CSS/SVG, pointer-events-none).
 * Auth variant shows a balanced set on mobile & desktop; stage variant only adorns outer desktop edges.
 */
export const AmbientY2KCharms = memo(function AmbientY2KCharms({ variant = 'auth' }) {
  if (variant === 'stage') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 hidden md:block overflow-hidden"
      >
        <Y2KSparkle
          size={18}
          fill="#ffffff"
          className="absolute top-3 left-3 y2k-charm-drift opacity-85"
        />
        <Y2KSparkle
          size={14}
          fill="var(--y2k-badge-bg)"
          className="absolute top-4 right-5 y2k-charm-drift-slow opacity-90"
        />
        <Y2KHeartCharm
          size={16}
          fill="var(--y2k-gloss-3)"
          className="absolute bottom-4 left-4 y2k-charm-drift-slow opacity-80"
        />
        <Y2KSparkle
          size={18}
          fill="#ffffff"
          className="absolute bottom-3 right-4 y2k-charm-drift opacity-85"
        />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      {/* Mobile + Desktop balanced trio */}
      <Y2KCloudCharm
        width={42}
        className="absolute top-[11%] left-[5%] sm:left-[11%] y2k-charm-drift opacity-90"
      />
      <Y2KSparkle
        size={16}
        fill="var(--y2k-badge-bg)"
        className="absolute top-[16%] right-[8%] sm:right-[14%] y2k-charm-drift-slow opacity-90"
      />
      <Y2KHeartCharm
        size={17}
        fill="var(--y2k-gloss-3)"
        className="absolute bottom-[11%] right-[9%] sm:right-[16%] y2k-charm-drift opacity-85"
      />
      {/* Extra charms on wider screens only */}
      <Y2KSparkle
        size={20}
        fill="#ffffff"
        className="hidden sm:block absolute bottom-[15%] left-[13%] y2k-charm-drift-slow opacity-85"
      />
      <Y2KCloudCharm
        width={36}
        className="hidden md:block absolute top-[48%] right-[8%] y2k-charm-drift-slow opacity-80"
      />
      <span
        className="hidden md:block absolute top-[44%] left-[9%] w-3.5 h-3.5 rounded-full border-[1.5px] border-[#111300] y2k-charm-drift opacity-75"
        style={{ background: 'linear-gradient(180deg, #ffffff 0%, var(--y2k-gloss-4) 100%)' }}
      />
    </div>
  );
});

/**
 * Condensed outlined serif brand wordmark inspired by new-ui-2.jpg.
 */
export const RetroWordmark = memo(function RetroWordmark({
  text = 'WhatsApp',
  size = 'md',
  orbit = false,
  className = '',
}) {
  if (orbit) {
    return (
      <div className={`relative inline-block px-7 py-1.5 y2k-wordmark-float ${className}`}>
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-5 inset-y-1 w-[calc(100%+40px)] h-[calc(100%-8px)]"
          viewBox="0 0 420 90"
          fill="none"
          preserveAspectRatio="none"
        >
          <ellipse
            cx="210"
            cy="46"
            rx="198"
            ry="26"
            stroke="#111300"
            strokeWidth="1.5"
            transform="rotate(-2.5 210 46)"
          />
        </svg>
        <Y2KSparkle
          size={17}
          fill="var(--y2k-badge-bg)"
          className="absolute -top-1.5 right-0 z-20 y2k-twinkle"
        />
        <Y2KSparkle
          size={13}
          fill="#ffffff"
          className="absolute -bottom-1 left-1 z-20 y2k-twinkle-alt"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -ml-1.5 -mt-1.5 z-20 w-2.5 h-2.5 rounded-full border-[1.5px] border-[#111300] y2k-orbit-dot"
          style={{ background: 'linear-gradient(180deg, #ffffff 0%, var(--y2k-gloss-4) 100%)' }}
        />
        <span className="y2k-wordmark-hero relative z-10">{text}</span>
      </div>
    );
  }

  return (
    <span
      className={`${
        size === 'sm' ? 'y2k-wordmark-sm' : 'y2k-wordmark-md'
      } ${className}`}
    >
      {text}
    </span>
  );
});

/**
 * Message read/delivered/sent tick styled in crisp Y2K accent.
 */
export const TickIcon = memo(function TickIcon({ tick, className = '' }) {
  if (tick === 'pending') {
    return (
      <Clock
        key="pending"
        title="Menunggu koneksi internet"
        className={`w-3.5 h-3.5 text-[#767a70] shrink-0 ${className}`}
        strokeWidth={2.4}
      />
    );
  }
  if (tick === 'read') {
    return (
      <CheckCheck
        key="read"
        className={`w-3.5 h-3.5 shrink-0 y2k-tick-pop ${className}`}
        style={{ color: 'var(--y2k-tick)' }}
        strokeWidth={2.6}
      />
    );
  }
  if (tick === 'delivered') {
    return (
      <CheckCheck
        key="delivered"
        className={`w-3.5 h-3.5 text-[#767a70] shrink-0 y2k-tick-pop ${className}`}
        strokeWidth={2.4}
      />
    );
  }
  return (
    <Check
      key="sent"
      className={`w-3.5 h-3.5 text-[#767a70] shrink-0 ${className}`}
      strokeWidth={2.4}
    />
  );
});
