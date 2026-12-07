import type { ReactNode } from 'react';

export type StudioIconName = 'sparkles' | 'chat' | 'quiz' | 'cards' | 'library' | 'settings' | 'arrow' | 'send' | 'check' | 'close' | 'moon' | 'sun';

export function StudioIcon({ name, size = 20 }: { name: StudioIconName; size?: number }) {
  const paths: Record<StudioIconName, ReactNode> = {
    sparkles: <><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z" /><path d="m20 2 .6 1.4L22 4l-1.4.6L20 6l-.6-1.4L18 4l1.4-.6Z" /></>,
    chat: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H12a9 9 0 0 1-4-.9L3 21l1.9-5A9 9 0 0 1 4 12v-.5a8.5 8.5 0 0 1 17 0Z" />,
    quiz: <><rect x="5" y="4" width="14" height="17" rx="3" /><path d="M9 3h6v3H9zM9 11h6M9 15h4" /></>,
    cards: <><rect x="7" y="6" width="13" height="15" rx="2" /><path d="M16 3H5a2 2 0 0 0-2 2v12M11 11h5M11 15h3" /></>,
    library: <><path d="M4 4h4v16H4zM8 4h5v16H8zM16 4l4-1 4 16-4 1Z" transform="translate(-1 0)" /></>,
    settings: <><path d="m9 3-.6 2.3-2 .9-2.2-.6-2 3.4 1.6 1.7v2.6L2.2 15l2 3.4 2.2-.6 2 .9L9 21h4l.6-2.3 2-.9 2.2.6 2-3.4-1.6-1.7v-2.6L19.8 9l-2-3.4-2.2.6-2-.9L13 3Z" transform="translate(1 0)" /><circle cx="12" cy="12" r="3" /></>,
    arrow: <path d="M6 18 18 6M6 6h12v12" />,
    send: <><path d="m21 3-7 18-4-7-7-4Z" /><path d="m10 14 6-6" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z" />,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function StudyIllustration() {
  return <svg className="studio-illustration" viewBox="0 0 200 130" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="studio-art-bg" x2="200" y2="130" gradientUnits="userSpaceOnUse"><stop stopColor="#E9D9FF" /><stop offset="1" stopColor="#D7B8FA" /></linearGradient>
      <linearGradient id="studio-art-book" x1="44" y1="90" x2="151" y2="115" gradientUnits="userSpaceOnUse"><stop stopColor="#8C46F4" /><stop offset="1" stopColor="#5825B9" /></linearGradient>
      <linearGradient id="studio-art-cap" x1="58" y1="45" x2="140" y2="75" gradientUnits="userSpaceOnUse"><stop stopColor="#9958F0" /><stop offset="1" stopColor="#5720AC" /></linearGradient>
      <filter id="studio-art-shadow" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
    </defs>
    <rect width="200" height="130" rx="18" fill="url(#studio-art-bg)" />
    <circle cx="31" cy="25" r="29" fill="white" opacity=".12" />
    <circle cx="185" cy="127" r="50" fill="white" opacity=".13" />
    <ellipse cx="103" cy="111" rx="62" ry="8" fill="#6625B9" opacity=".24" filter="url(#studio-art-shadow)" />
    <path d="m47 86 67-12 40 16-64 16-43-9c-7-2-7-9 0-11Z" fill="#5821AA" />
    <path d="m48 90 42 10 62-13v18l-62 15-42-11c-10-3-10-16 0-19Z" fill="url(#studio-art-book)" />
    <path d="m49 93 41 10 59-13v11l-59 14-41-10c-5-2-5-10 0-12Z" fill="#FCF8FF" />
    <path d="m91 107 53-12m-53 16 53-12" stroke="#DFD2F2" strokeWidth="1.5" />
    <path d="m117 108 11-3 5 19-8-3-6 5Z" fill="#D5EA65" />
    <path d="m55 72 58-11 37 13-59 14-36-9c-5-1-5-6 0-7Z" fill="#A373E5" />
    <path d="m57 77 34 8 56-12v9L91 95l-34-8Z" fill="#FFF9FF" />
    <path d="m55 85 36 9 59-14v5L91 99l-36-9Z" fill="#7B38D5" />
    <path d="M70 54v21c17 10 39 9 58-1V53Z" fill="#5825A1" />
    <path d="M70 54v21c8 5 17 7 27 7V55Z" fill="#7134BD" />
    <path d="m40 48 62-24 62 22-62 25Z" fill="url(#studio-art-cap)" />
    <path d="m40 48 62 23 62-25v5l-62 25-62-23Z" fill="#5922A6" />
    <path d="m103 48 32 9v24" stroke="#C8A1F8" strokeWidth="2.5" strokeLinecap="round" />
    <ellipse cx="103" cy="48" rx="5" ry="2.5" fill="#4C218D" />
    <path d="m135 79-4 12h8Z" fill="#D9ED77" />
    <path d="m157 20 2-8m8 15 6-6m-4 16 8-1" stroke="#FAFFE2" strokeWidth="5" strokeLinecap="round" />
    <path d="m157 20 2-8m8 15 6-6m-4 16 8-1" stroke="#DAEB70" strokeWidth="2" strokeLinecap="round" />
    <path d="m25 76 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" fill="#FFF9FF" opacity=".8" />
  </svg>;
}
