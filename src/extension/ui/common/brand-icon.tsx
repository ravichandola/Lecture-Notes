import {useId} from 'react';

export function BrandMark({size = 34}: {size?: number}) {
  const uid = useId().replace(/:/g, '');
  const bgId = `ns-bg-${uid}`;
  const shineId = `ns-shine-${uid}`;
  const cardId = `ns-card-${uid}`;
  const playId = `ns-play-${uid}`;
  const sparkId = `ns-spark-${uid}`;

  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 128 128" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" style={{stopColor: 'var(--brand-bg-1, #4338CA)'}} />
          <stop offset="52%" style={{stopColor: 'var(--brand-bg-2, #6D28D9)'}} />
          <stop offset="100%" style={{stopColor: 'var(--brand-bg-3, #8B5CF6)'}} />
        </linearGradient>
        <linearGradient id={shineId} x1="64" y1="6" x2="64" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={cardId} x1="28" y1="24" x2="96" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="100%" style={{stopColor: 'var(--brand-card, #F1ECFE)'}} />
        </linearGradient>
        <linearGradient id={playId} x1="40" y1="40" x2="72" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" style={{stopColor: 'var(--brand-play-1, #4F46E5)'}} />
          <stop offset="100%" style={{stopColor: 'var(--brand-play-2, #7C3AED)'}} />
        </linearGradient>
        <linearGradient id={sparkId} x1="90" y1="16" x2="108" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF3C7" />
          <stop offset="100%" stopColor="#FCD34D" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="116" height="116" rx="28" fill={`url(#${bgId})`} />
      <rect x="7" y="7" width="114" height="114" rx="27" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="2" />
      <rect x="6" y="6" width="116" height="58" rx="28" fill={`url(#${shineId})`} />
      <rect x="24" y="22" width="76" height="84" rx="14" fill={`url(#${cardId})`} />
      <rect x="33" y="31" width="58" height="34" rx="9" fill={`url(#${playId})`} />
      <path
        d="M56.5 40.5L70.5 48L56.5 55.5V40.5Z"
        fill="#FFFFFF"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect
        x="34"
        y="73"
        width="44"
        height="7"
        rx="3.5"
        style={{fill: 'var(--brand-line, #6D28D9)'}}
        fillOpacity="0.88"
      />
      <rect
        x="34"
        y="85"
        width="56"
        height="6"
        rx="3"
        style={{fill: 'var(--brand-line-soft, #8B5CF6)'}}
        fillOpacity="0.48"
      />
      <rect
        x="34"
        y="95"
        width="36"
        height="6"
        rx="3"
        style={{fill: 'var(--brand-line-soft, #8B5CF6)'}}
        fillOpacity="0.34"
      />
      <circle cx="98" cy="28" r="14" style={{fill: 'var(--brand-badge, #5B21B6)'}} />
      <circle cx="98" cy="28" r="14" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="2" />
      <path
        d="M98 18.5L100.3 25.7L107.5 28L100.3 30.3L98 37.5L95.7 30.3L88.5 28L95.7 25.7L98 18.5Z"
        fill={`url(#${sparkId})`}
      />
    </svg>
  );
}
