/**
 * Answer feedback: a small mascot that jumps up and cheers when a recall is right, and slumps and shakes its
 * head when it is wrong. It lives in its own pointer-transparent layer (outside the card), so it keeps playing
 * while the session moves to the next card. Motion is skipped when the OS or the app asks for reduced motion.
 */
import {useEffect, useState} from 'react';
import type {CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {playThemeSound} from '../../ui/fx/moments.ts';

export type FeedbackKind = 'right' | 'almost' | 'wrong' | 'forgot';
export type MascotMood = 'happy' | 'sad' | 'calm';

const SHOW_MS = 2000;
const EVENT = 'notestream:answer-feedback';

const COPY: Record<FeedbackKind, {title: string; lines: string[]}> = {
  right: {title: 'You’re right!', lines: ['Nailed it 🎯', 'Spot on, keep going!', 'Your memory is on fire 🔥', 'Brilliant recall ✨']},
  almost: {title: 'Almost there!', lines: ['A bit shaky — it will stick soon.', 'Good effort, we’ll see it again.']},
  wrong: {title: 'Not quite…', lines: ['No stress — you’ll see it again today.', 'Mistakes are how memory grows 🌱', 'Shake it off, next one!']},
  forgot: {title: 'No worries!', lines: ['Read the answer — it comes back soon.', 'Forgetting is part of learning 🌱']},
};

const CONFETTI = ['#a78bfa', '#f472b6', '#facc15', '#34d399', '#60a5fa', '#fb923c'];

function reducedMotion() {
  return document.documentElement.dataset.reducedMotion === 'true' ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];

/** Shows the feedback mascot. Safe to call often: a newer call replaces the one on screen. */
export function showAnswerFeedback(kind: FeedbackKind) {
  if (typeof document === 'undefined') return;
  mountHost();
  window.dispatchEvent(new CustomEvent(EVENT, {detail: kind}));
  try { playThemeSound(kind === 'right' ? 'complete' : kind === 'almost' ? 'xp' : 'error'); } catch {}
}

let mounted = false;
function mountHost() {
  if (mounted) return;
  mounted = true;
  const el = document.createElement('div');
  el.className = 'answer-feedback-host';
  document.body.append(el);
  createRoot(el).render(<FeedbackLayer />);
}

interface Shown { id: number; kind: FeedbackKind; line: string; still: boolean }

function FeedbackLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener = (event: Event) => {
      const kind = (event as CustomEvent<FeedbackKind>).detail;
      clearTimeout(timer);
      setShown({id: Date.now(), kind, line: pick(COPY[kind].lines), still: reducedMotion()});
      timer = setTimeout(() => setShown(null), SHOW_MS);
    };
    window.addEventListener(EVENT, listener);
    return () => { clearTimeout(timer); window.removeEventListener(EVENT, listener); };
  }, []);

  if (!shown) return <div aria-live="polite" className="tw:sr-only" />;
  const {kind, line, still} = shown;
  const good = kind === 'right';
  const mid = kind === 'almost';
  const tone = good ? 'tw:border-good-line tw:bg-good-bg tw:text-good-ink'
    : mid ? 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink'
      : 'tw:border-bad-line tw:bg-bad-bg tw:text-bad-ink';

  return <div key={shown.id} className="tw:pointer-events-none tw:fixed tw:inset-0 tw:z-[2147483000] tw:flex tw:items-end tw:justify-center tw:pb-16">
    <div aria-live="polite" className="tw:sr-only">{COPY[kind].title} {line}</div>
    {!still && <div aria-hidden="true" className={'tw:absolute tw:inset-0 tw:animate-vignette ' + (good
      ? 'tw:bg-[radial-gradient(ellipse_at_bottom,color-mix(in_srgb,var(--teal)_22%,transparent),transparent_60%)]'
      : mid ? 'tw:bg-[radial-gradient(ellipse_at_bottom,color-mix(in_srgb,var(--amber)_18%,transparent),transparent_60%)]'
        : 'tw:bg-[radial-gradient(ellipse_at_bottom,color-mix(in_srgb,var(--rose)_22%,transparent),transparent_60%)]')} />}

    <div aria-hidden="true" className={'tw:relative tw:flex tw:flex-col tw:items-center ' +
      (still ? '' : good || mid ? 'tw:animate-mascot-jump' : 'tw:animate-mascot-slump')}>
      <div className={'tw:relative tw:mb-3 tw:rounded-2xl tw:border-2 tw:px-5 tw:py-3 tw:text-center tw:shadow-xl ' + tone + (still ? '' : ' tw:animate-bubble')}>
        <div className="tw:text-2xl tw:font-extrabold tw:tracking-tight">{COPY[kind].title}</div>
        <div className="tw:mt-0.5 tw:text-sm tw:font-medium tw:opacity-90">{line}</div>
        <span className={'tw:absolute tw:-bottom-2 tw:left-1/2 tw:h-4 tw:w-4 tw:-translate-x-1/2 tw:rotate-45 tw:border-r-2 tw:border-b-2 ' + tone} />
      </div>
      <div className={still || good || mid ? '' : 'tw:animate-head-shake'}>
        <Mascot mood={good ? 'happy' : mid ? 'calm' : 'sad'} size={112} />
      </div>
      {good && !still && <Confetti />}
    </div>
  </div>;
}

function Confetti() {
  const pieces = Array.from({length: 26}, (_, index) => {
    const angle = (index / 26) * Math.PI * 2 + Math.random() * .4;
    const distance = 110 + Math.random() * 140;
    return {
      color: CONFETTI[index % CONFETTI.length],
      round: index % 3 === 0,
      style: {
        '--dx': Math.cos(angle) * distance + 'px',
        '--dy': Math.sin(angle) * distance - 60 + 'px',
        '--rot': (Math.random() * 720 - 360) + 'deg',
      } as CSSProperties,
    };
  });
  return <div className="tw:absolute tw:bottom-14 tw:left-1/2">
    {pieces.map((piece, index) => <span key={index} style={{...piece.style, background: piece.color}}
      className={'tw:absolute tw:block tw:animate-confetti ' + (piece.round ? 'tw:h-2.5 tw:w-2.5 tw:rounded-full' : 'tw:h-3 tw:w-1.5 tw:rounded-sm')} />)}
  </div>;
}

/** The study buddy: a round purple blob with a face that matches the moment. Purely decorative. */
export function Mascot({mood, size = 96, className = ''}: {mood: MascotMood; size?: number; className?: string}) {
  const happy = mood === 'happy';
  const sad = mood === 'sad';
  return <svg width={size} height={size} viewBox="0 0 120 120" className={className} aria-hidden="true">
    <defs>
      <radialGradient id={'mascot-body-' + mood} cx="38%" cy="30%" r="75%">
        <stop offset="0%" stopColor={sad ? '#c4b5fd' : '#c084fc'} />
        <stop offset="100%" stopColor={sad ? '#7c6fb0' : '#6d28d9'} />
      </radialGradient>
    </defs>
    <ellipse cx="60" cy="112" rx="30" ry="5" fill="#000" opacity=".12" />
    {/* arms: up and cheering, or down */}
    {happy
      ? <g stroke="#7c3aed" strokeWidth="7" strokeLinecap="round" fill="none">
        <path d="M24 62 Q10 46 14 28" /><path d="M96 62 Q110 46 106 28" />
      </g>
      : <g stroke={sad ? '#7c6fb0' : '#7c3aed'} strokeWidth="7" strokeLinecap="round" fill="none">
        <path d="M24 70 Q14 82 18 94" /><path d="M96 70 Q106 82 102 94" />
      </g>}
    <path d="M60 14 C92 14 104 40 104 66 C104 92 86 108 60 108 C34 108 16 92 16 66 C16 40 28 14 60 14 Z"
      fill={`url(#mascot-body-${mood})`} />
    <ellipse cx="44" cy="34" rx="12" ry="7" fill="#fff" opacity=".25" transform="rotate(-25 44 34)" />
    {/* eyes */}
    {happy
      ? <g stroke="#1e1033" strokeWidth="5" strokeLinecap="round" fill="none">
        <path d="M38 58 Q45 49 52 58" /><path d="M68 58 Q75 49 82 58" />
      </g>
      : <g>
        <ellipse cx="45" cy="58" rx="8" ry="9" fill="#fff" /><ellipse cx="75" cy="58" rx="8" ry="9" fill="#fff" />
        <circle cx={sad ? 44 : 46} cy={sad ? 61 : 59} r="4.5" fill="#1e1033" />
        <circle cx={sad ? 74 : 76} cy={sad ? 61 : 59} r="4.5" fill="#1e1033" />
        {sad && <><path d="M35 46 L52 50" stroke="#1e1033" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M85 46 L68 50" stroke="#1e1033" strokeWidth="3.5" strokeLinecap="round" /></>}
      </g>}
    <ellipse cx="34" cy="72" rx="7" ry="4" fill="#f9a8d4" opacity={sad ? .35 : .8} />
    <ellipse cx="86" cy="72" rx="7" ry="4" fill="#f9a8d4" opacity={sad ? .35 : .8} />
    {/* mouth */}
    {happy
      ? <path d="M44 74 Q60 94 76 74 Z" fill="#1e1033" stroke="#1e1033" strokeWidth="3" strokeLinejoin="round" />
      : sad
        ? <path d="M47 86 Q60 76 73 86" stroke="#1e1033" strokeWidth="4" strokeLinecap="round" fill="none" />
        : <path d="M48 80 Q60 86 72 80" stroke="#1e1033" strokeWidth="4" strokeLinecap="round" fill="none" />}
    {happy && <path d="M53 84 Q60 90 67 84" fill="#fb7185" />}
    {sad && <path d="M88 60 Q92 68 88 72 Q84 68 88 60 Z" fill="#7dd3fc" />}
  </svg>;
}
