import type {ReactNode} from 'react';

export type StudioIconName =
  | 'sparkles'
  | 'chat'
  | 'quiz'
  | 'cards'
  | 'library'
  | 'settings'
  | 'arrow'
  | 'send'
  | 'check'
  | 'close'
  | 'moon'
  | 'sun'
  | 'calendar';

export function StudioIcon({name, size = 20}: {name: StudioIconName; size?: number}) {
  const paths: Record<StudioIconName, ReactNode> = {
    sparkles: (
      <>
        <path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z" />
        <path d="m20 2 .6 1.4L22 4l-1.4.6L20 6l-.6-1.4L18 4l1.4-.6Z" />
      </>
    ),
    chat: (
      <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H12a9 9 0 0 1-4-.9L3 21l1.9-5A9 9 0 0 1 4 12v-.5a8.5 8.5 0 0 1 17 0Z" />
    ),
    quiz: (
      <>
        <rect x="5" y="4" width="14" height="17" rx="3" />
        <path d="M9 3h6v3H9zM9 11h6M9 15h4" />
      </>
    ),
    cards: (
      <>
        <rect x="7" y="6" width="13" height="15" rx="2" />
        <path d="M16 3H5a2 2 0 0 0-2 2v12M11 11h5M11 15h3" />
      </>
    ),
    library: (
      <>
        <path d="M4 4h4v16H4zM8 4h5v16H8zM16 4l4-1 4 16-4 1Z" transform="translate(-1 0)" />
      </>
    ),
    settings: (
      <>
        <path
          d="m9 3-.6 2.3-2 .9-2.2-.6-2 3.4 1.6 1.7v2.6L2.2 15l2 3.4 2.2-.6 2 .9L9 21h4l.6-2.3 2-.9 2.2.6 2-3.4-1.6-1.7v-2.6L19.8 9l-2-3.4-2.2.6-2-.9L13 3Z"
          transform="translate(1 0)"
        />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
    arrow: <path d="M6 18 18 6M6 6h12v12" />,
    send: (
      <>
        <path d="m21 3-7 18-4-7-7-4Z" />
        <path d="m10 14 6-6" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
    calendar: (
      <>
        <rect x="4" y="5" width="16" height="16" rx="2" />
        <path d="M8 3v4M16 3v4M4 10h16M8 14h3M8 17h6" />
      </>
    ),
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}
