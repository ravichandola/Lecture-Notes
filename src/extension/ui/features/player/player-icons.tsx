export function PlayerIcon({
  name,
  size = 20,
}: {
  name:
    | 'play'
    | 'pause'
    | 'volume-high'
    | 'volume-low'
    | 'volume-mute'
    | 'captions'
    | 'settings'
    | 'theater'
    | 'pip'
    | 'fullscreen'
    | 'fullscreen-exit'
    | 'camera'
    | 'search'
    | 'prev'
    | 'next'
    | 'loop'
    | 'keyboard'
    | 'list'
    | 'chapters'
    | 'close'
    | 'menu'
    | 'back'
    | 'replay'
    | 'trash'
    | 'edit'
    | 'check'
    | 'clock';
  size?: number;
}) {
  const common = {width: size, height: size, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true as const};
  switch (name) {
    case 'play':
      return (
        <svg {...common}>
          <path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" />
        </svg>
      );
    case 'pause':
      return (
        <svg {...common}>
          <rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" />
          <rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" />
        </svg>
      );
    case 'volume-high':
      return (
        <svg {...common}>
          <path d="M4 9.5h4l5-4v13l-5-4H4v-5z" fill="currentColor" />
          <path
            d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'volume-low':
      return (
        <svg {...common}>
          <path d="M4 9.5h4l5-4v13l-5-4H4v-5z" fill="currentColor" />
          <path d="M16.5 8.5a5 5 0 010 7" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'volume-mute':
      return (
        <svg {...common}>
          <path d="M4 9.5h4l5-4v13l-5-4H4v-5z" fill="currentColor" />
          <path d="M16.5 9.5l5 5M21.5 9.5l-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'captions':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M10.5 10.2a2.2 2.2 0 100 3.6M16.5 10.2a2.2 2.2 0 100 3.6"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'theater':
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <rect x="6" y="9" width="12" height="6" rx="1" fill="currentColor" fillOpacity="0.28" />
        </svg>
      );
    case 'pip':
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <rect x="11.5" y="11" width="7" height="5" rx="1" fill="currentColor" />
        </svg>
      );
    case 'fullscreen':
      return (
        <svg {...common}>
          <path
            d="M4 9V5h4M16 5h4v4M20 15v4h-4M8 19H4v-4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'fullscreen-exit':
      return (
        <svg {...common}>
          <path
            d="M8 5v4H4M16 5v4h4M20 15h-4v4M4 15h4v4"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'camera':
      return (
        <svg {...common}>
          <path
            d="M4 8.5A2.5 2.5 0 016.5 6h2l1.4-1.8h4.2L15.5 6h2A2.5 2.5 0 0120 8.5v8A2.5 2.5 0 0117.5 19h-11A2.5 2.5 0 014 16.5v-8z"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="12" cy="12.5" r="3" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'search':
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M16 16l4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'prev':
      return (
        <svg {...common}>
          <rect x="5" y="6" width="2.2" height="12" rx="1" fill="currentColor" />
          <path d="M18 6.5v11L9 12l9-5.5z" fill="currentColor" />
        </svg>
      );
    case 'next':
      return (
        <svg {...common}>
          <rect x="16.8" y="6" width="2.2" height="12" rx="1" fill="currentColor" />
          <path d="M6 6.5v11L15 12 6 6.5z" fill="currentColor" />
        </svg>
      );
    case 'loop':
      return (
        <svg {...common}>
          <path
            d="M17 4l3 3-3 3M7 20l-3-3 3-3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M20 7H8a4 4 0 00-4 4v1M4 17h12a4 4 0 004-4v-1"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'keyboard':
      return (
        <svg {...common}>
          <rect x="3" y="6" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M7 10h2M11 10h2M15 10h2M7 14h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'list':
      return (
        <svg {...common}>
          <path
            d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'chapters':
      return (
        <svg {...common}>
          <path d="M4 6h16M4 12h10M4 18h14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'close':
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'menu':
      return (
        <svg {...common}>
          <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'back':
      return (
        <svg {...common}>
          <path d="M15 6l-6 6 6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'replay':
      return (
        <svg {...common}>
          <path
            d="M4 12a8 8 0 102.3-5.6L4 8.5M4 4v4.5h4.5"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'edit':
      return (
        <svg {...common}>
          <path
            d="M4 20h4L18.5 9.5a2.1 2.1 0 00-3-3L5 17v3zM14 8l3 3"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'check':
      return (
        <svg {...common}>
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.8" />
          <path
            d="M12 7.5V12l3 2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'trash':
      return (
        <svg {...common}>
          <path
            d="M5 7h14M9.5 7V4.8c0-.44.36-.8.8-.8h3.4c.44 0 .8.36.8.8V7M7.5 7l.7 11.4c.05.9.8 1.6 1.7 1.6h4.2c.9 0 1.65-.7 1.7-1.6L16.5 7"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}
