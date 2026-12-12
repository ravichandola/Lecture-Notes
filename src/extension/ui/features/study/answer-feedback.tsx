/**
 * Answer reaction: after each answer a small mascot pops up with a random, playful reaction. It never says right or
 * wrong: answers are judged once, together, at the end of the session. It lives in its own pointer-transparent
 * layer (outside the card), so it keeps playing while the session moves on. Motion is skipped when the OS or the
 * app asks for reduced motion.
 */
import {useEffect, useState} from 'react';
import type {CSSProperties} from 'react';
import {createRoot} from 'react-dom/client';
import {playThemeSound} from '../../common/fx/moments.ts';

export type MascotMood = 'happy' | 'sad' | 'calm';

const SHOW_MS = 1700;
const EVENT = 'notestream:answer-reaction';

const TITLES = [
  'Noted! ✍️',
  'Locked in 🔒',
  'Brain gains 💪',
  'On to the next ⚡',
  'Thinking cap on 🎓',
  'Ooh, interesting 🤔',
  'Keep it rolling 🚀',
  'Memory muscles 🧠',
  'Nice flow 🌊',
  'Saved! 📝',
  'Here we go 🎢',
  'Zoom zoom 🏎️',
];
const LINES = [
  'Your score comes at the end.',
  'One step closer to remembering it for good.',
  'Every answer trains your memory.',
  'Stay in the zone.',
  'Keep that streak of focus going.',
  'Scores land in your scorecard.',
];
const MOTIONS = ['tw:animate-mascot-jump', 'tw:animate-pop-in', 'tw:animate-mascot-jump'] as const;
const TONES = [
  'tw:border-line tw:bg-lavender tw:text-accent',
  'tw:border-sky-300 tw:bg-sky-50 tw:text-sky-800',
  'tw:border-pink-300 tw:bg-pink-50 tw:text-pink-800',
  'tw:border-amber-300 tw:bg-amber-50 tw:text-amber-800',
];

const CONFETTI = ['#a78bfa', '#f472b6', '#facc15', '#34d399', '#60a5fa', '#fb923c'];

function reducedMotion() {
  return (
    document.documentElement.dataset.reducedMotion === 'true' ||
    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  );
}

const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

/** Shows a random reaction. Safe to call often: a newer call replaces the one on screen. */
export function showAnswerReaction() {
  if (typeof document === 'undefined') return;
  mountHost();
  window.dispatchEvent(new CustomEvent(EVENT));
  try {
    playThemeSound('xp');
  } catch {
    /* A sound is a bonus; never let it break grading. */
  }
}

let mounted = false;
function mountHost() {
  if (mounted) return;
  mounted = true;
  const el = document.createElement('div');
  el.className = 'answer-feedback-host';
  document.body.append(el);
  createRoot(el).render(<ReactionLayer />);
}

interface Shown {
  id: number;
  title: string;
  line: string;
  motion: string;
  tone: string;
  mood: MascotMood;
  wiggle: boolean;
  confetti: boolean;
  still: boolean;
}

function ReactionLayer() {
  const [shown, setShown] = useState<Shown | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = '';
    const listener = () => {
      clearTimeout(timer);
      let title = pick(TITLES);
      if (title === last) title = pick(TITLES);
      last = title;
      setShown({
        id: Date.now(),
        title,
        line: pick(LINES),
        motion: pick(MOTIONS),
        tone: pick(TONES),
        mood: Math.random() < 0.5 ? 'happy' : 'calm',
        wiggle: Math.random() < 0.4,
        confetti: Math.random() < 0.35,
        still: reducedMotion(),
      });
      timer = setTimeout(() => setShown(null), SHOW_MS);
    };
    window.addEventListener(EVENT, listener);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(EVENT, listener);
    };
  }, []);

  if (!shown) return <div aria-live="polite" className="tw:sr-only" />;
  const {title, line, motion, tone, mood, wiggle, confetti, still} = shown;
  return (
    <div
      key={shown.id}
      className="tw:pointer-events-none tw:fixed tw:inset-0 tw:z-[2147483000] tw:flex tw:items-end tw:justify-center tw:pb-16"
    >
      <div aria-live="polite" className="tw:sr-only">
        {title}
      </div>
      <div aria-hidden="true" className={'tw:relative tw:flex tw:flex-col tw:items-center ' + (still ? '' : motion)}>
        <div
          className={
            'tw:relative tw:mb-3 tw:rounded-2xl tw:border-2 tw:px-5 tw:py-2.5 tw:text-center tw:shadow-xl ' +
            tone +
            (still ? '' : ' tw:animate-bubble')
          }
        >
          <div className="tw:text-xl tw:font-extrabold tw:tracking-tight">{title}</div>
          <div className="tw:mt-0.5 tw:text-xs tw:font-semibold tw:opacity-85">{line}</div>
          <span
            className={
              'tw:absolute tw:-bottom-2 tw:left-1/2 tw:h-4 tw:w-4 tw:-translate-x-1/2 tw:rotate-45 tw:border-r-2 tw:border-b-2 ' +
              tone
            }
          />
        </div>
        <div className={still || !wiggle ? '' : 'tw:animate-head-shake'}>
          <Mascot mood={mood} size={96} />
        </div>
        {confetti && !still && <Confetti />}
      </div>
    </div>
  );
}

function Confetti() {
  const pieces = Array.from({length: 26}, (_, index) => {
    const angle = (index / 26) * Math.PI * 2 + Math.random() * 0.4;
    const distance = 110 + Math.random() * 140;
    return {
      color: CONFETTI[index % CONFETTI.length],
      round: index % 3 === 0,
      style: {
        '--dx': Math.cos(angle) * distance + 'px',
        '--dy': Math.sin(angle) * distance - 60 + 'px',
        '--rot': Math.random() * 720 - 360 + 'deg',
      } as CSSProperties,
    };
  });
  return (
    <div className="tw:absolute tw:bottom-14 tw:left-1/2">
      {pieces.map((piece, index) => (
        <span
          key={index}
          style={{...piece.style, background: piece.color}}
          className={
            'tw:absolute tw:block tw:animate-confetti ' +
            (piece.round ? 'tw:h-2.5 tw:w-2.5 tw:rounded-full' : 'tw:h-3 tw:w-1.5 tw:rounded-sm')
          }
        />
      ))}
    </div>
  );
}

/** The study buddy: a round purple blob with a face that matches the moment. Purely decorative. */
export function Mascot({mood, size = 96, className = ''}: {mood: MascotMood; size?: number; className?: string}) {
  const happy = mood === 'happy';
  const sad = mood === 'sad';
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={'mascot-body-' + mood} cx="38%" cy="30%" r="75%">
          <stop offset="0%" stopColor={sad ? '#c4b5fd' : '#c084fc'} />
          <stop offset="100%" stopColor={sad ? '#7c6fb0' : '#6d28d9'} />
        </radialGradient>
      </defs>
      <ellipse cx="60" cy="112" rx="30" ry="5" fill="#000" opacity=".12" />
      {/* arms: up and cheering, or down */}
      {happy ? (
        <g stroke="#7c3aed" strokeWidth="7" strokeLinecap="round" fill="none">
          <path d="M24 62 Q10 46 14 28" />
          <path d="M96 62 Q110 46 106 28" />
        </g>
      ) : (
        <g stroke={sad ? '#7c6fb0' : '#7c3aed'} strokeWidth="7" strokeLinecap="round" fill="none">
          <path d="M24 70 Q14 82 18 94" />
          <path d="M96 70 Q106 82 102 94" />
        </g>
      )}
      <path
        d="M60 14 C92 14 104 40 104 66 C104 92 86 108 60 108 C34 108 16 92 16 66 C16 40 28 14 60 14 Z"
        fill={`url(#mascot-body-${mood})`}
      />
      <ellipse cx="44" cy="34" rx="12" ry="7" fill="#fff" opacity=".25" transform="rotate(-25 44 34)" />
      {/* eyes */}
      {happy ? (
        <g stroke="#1e1033" strokeWidth="5" strokeLinecap="round" fill="none">
          <path d="M38 58 Q45 49 52 58" />
          <path d="M68 58 Q75 49 82 58" />
        </g>
      ) : (
        <g>
          <ellipse cx="45" cy="58" rx="8" ry="9" fill="#fff" />
          <ellipse cx="75" cy="58" rx="8" ry="9" fill="#fff" />
          <circle cx={sad ? 44 : 46} cy={sad ? 61 : 59} r="4.5" fill="#1e1033" />
          <circle cx={sad ? 74 : 76} cy={sad ? 61 : 59} r="4.5" fill="#1e1033" />
          {sad && (
            <>
              <path d="M35 46 L52 50" stroke="#1e1033" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M85 46 L68 50" stroke="#1e1033" strokeWidth="3.5" strokeLinecap="round" />
            </>
          )}
        </g>
      )}
      <ellipse cx="34" cy="72" rx="7" ry="4" fill="#f9a8d4" opacity={sad ? 0.35 : 0.8} />
      <ellipse cx="86" cy="72" rx="7" ry="4" fill="#f9a8d4" opacity={sad ? 0.35 : 0.8} />
      {/* mouth */}
      {happy ? (
        <path d="M44 74 Q60 94 76 74 Z" fill="#1e1033" stroke="#1e1033" strokeWidth="3" strokeLinejoin="round" />
      ) : sad ? (
        <path d="M47 86 Q60 76 73 86" stroke="#1e1033" strokeWidth="4" strokeLinecap="round" fill="none" />
      ) : (
        <path d="M48 80 Q60 86 72 80" stroke="#1e1033" strokeWidth="4" strokeLinecap="round" fill="none" />
      )}
      {happy && <path d="M53 84 Q60 90 67 84" fill="#fb7185" />}
      {sad && <path d="M88 60 Q92 68 88 72 Q84 68 88 60 Z" fill="#7dd3fc" />}
    </svg>
  );
}
