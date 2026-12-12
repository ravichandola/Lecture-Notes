/**
 * The NoteStream Player landing: the rotating headline, a live preview that acts out what happens after a file is
 * dropped (captions stream in, notes appear, a slide is captured), and the feature grid. Presentation only:
 * the player owns files, drag-and-drop and errors.
 */
import {useStep} from '../../common/use-step.ts';
import type {CSSProperties, ReactNode} from 'react';
import {PlayerIcon} from './player-icons.tsx';

const HEADLINES = [
  ['Press', 'play.', 'We', 'take', 'the', 'notes.'],
  ['Drop', 'a', 'lecture.', 'Get', 'a', 'study', 'guide.'],
  ['Any', 'video.', 'Instant', 'flashcards.'],
  ['Watch', 'less.', 'Remember', 'more.'],
] as const;

/**
 * The headline, one word at a time; the last two words carry the accent gradient. Every phrase sits in the
 * same grid cell, the idle ones invisible, so the cell is as tall as the longest one and nothing below jumps.
 */
export function CinemaHeadline() {
  const index = useStep(HEADLINES.length, 4200);
  return (
    <h2 className="player-hero-headline tw:m-0 tw:grid tw:text-4xl tw:font-black tw:leading-[1.05] tw:tracking-tight tw:text-ink tw:sm:text-5xl tw:lg:text-[3.1rem]">
      <span className="tw:sr-only">{HEADLINES[index].join(' ')}</span>
      {HEADLINES.map((words, phrase) => (
        <span
          key={phrase === index ? 'on' + index : phrase}
          aria-hidden="true"
          className={'tw:col-start-1 tw:row-start-1 ' + (phrase === index ? '' : 'tw:invisible')}
        >
          {words.map((word, i) => (
            <span
              key={i}
              className={
                'tw:mr-[.22em] tw:inline-block ' +
                (phrase === index ? 'tw:anim:animate-rise-in ' : '') +
                (i >= words.length - 2
                  ? 'tw:bg-linear-to-r tw:from-accent tw:via-accent-hover tw:to-accent tw:bg-[length:200%_auto] tw:bg-clip-text tw:text-transparent tw:anim:animate-shine'
                  : '')
              }
              style={{animationDelay: i * 70 + 'ms'}}
            >
              {word}
            </span>
          ))}
        </span>
      ))}
    </h2>
  );
}

const CAPTIONS = [
  'A hash map stores key → value pairs.',
  'Lookups take constant time on average.',
  'Collisions are handled by chaining…',
  '…or by probing for the next free slot.',
];
const NOTES = [
  {icon: '📌', title: 'Hash maps', text: 'O(1) average lookup'},
  {icon: '⚡', title: 'Collisions', text: 'Chaining vs probing'},
  {icon: '🧠', title: 'Flashcard ready', text: 'What is a load factor?'},
];

/** A miniature NoteStream Player at work. Decorative: hidden from assistive tech. */
export function CinemaPreview() {
  const step = useStep(6, 1500);
  const progress = 18 + step * 13;
  return (
    <div aria-hidden="true" className="tw:relative tw:w-full tw:select-none tw:anim:animate-pop-in">
      {/* Soft halo behind the window. */}
      <div className="tw:absolute tw:-inset-6 tw:rounded-[2.5rem] tw:bg-linear-to-br tw:from-accent/35 tw:via-lavender/40 tw:to-transparent tw:blur-2xl" />
      <div className="tw:relative tw:overflow-hidden tw:rounded-3xl tw:border tw:border-solid tw:border-line-strong tw:bg-canvas tw:shadow-2xl tw:ring-1 tw:ring-accent/20 tw:transition tw:duration-500 tw:hover:-translate-y-1 tw:hover:rotate-[-.4deg]">
        <div className="tw:flex tw:items-center tw:gap-1.5 tw:border-0 tw:border-b tw:border-solid tw:border-line tw:px-4 tw:py-2.5">
          <span className="tw:size-2.5 tw:rounded-full tw:bg-bad/70" />
          <span className="tw:size-2.5 tw:rounded-full tw:bg-warn/70" />
          <span className="tw:size-2.5 tw:rounded-full tw:bg-good/70" />
          <span className="tw:ml-3 tw:truncate tw:text-xs tw:font-semibold tw:text-muted">03 · Hashing.mp4</span>
          <span className="tw:ml-auto tw:flex tw:items-center tw:gap-1.5 tw:rounded-full tw:bg-bad-bg tw:px-2 tw:py-0.5 tw:text-[10px] tw:font-black tw:uppercase tw:tracking-wider tw:text-bad-ink">
            <span className="tw:size-1.5 tw:rounded-full tw:bg-bad tw:anim:animate-pulse" /> Live notes
          </span>
        </div>
        <div className="tw:grid tw:gap-3 tw:p-3 tw:sm:grid-cols-[1.35fr_1fr]">
          {/* The "video": a slide with a moving playhead and the current caption. */}
          <div className="tw:relative tw:aspect-video tw:overflow-hidden tw:rounded-2xl tw:bg-linear-to-br tw:from-[#1d1540] tw:via-[#2a1d63] tw:to-[#0f0b24]">
            <div className="tw:absolute tw:inset-0 tw:bg-[radial-gradient(circle_at_30%_20%,rgba(167,139,250,.45),transparent_55%)]" />
            <div className="tw:absolute tw:left-4 tw:top-4 tw:right-4 tw:flex tw:flex-col tw:gap-1.5">
              <span className="tw:h-2.5 tw:w-2/3 tw:rounded-full tw:bg-white/80" />
              <span className="tw:h-1.5 tw:w-1/2 tw:rounded-full tw:bg-white/35" />
              <span className="tw:h-1.5 tw:w-3/5 tw:rounded-full tw:bg-white/35" />
            </div>
            <div className="tw:absolute tw:bottom-12 tw:left-4 tw:flex tw:gap-1.5">
              {[0, 1, 2, 3].map(i => (
                <span
                  key={i}
                  className={
                    'tw:grid tw:size-7 tw:place-items-center tw:rounded-md tw:text-[10px] tw:font-black tw:transition tw:duration-500 ' +
                    (i === step % 4
                      ? 'tw:scale-110 tw:bg-[#a78bfa] tw:text-[#140f2e]'
                      : 'tw:bg-white/15 tw:text-white/70')
                  }
                >
                  {['K', 'V', '#', '→'][i]}
                </span>
              ))}
            </div>
            {step === 3 && (
              <span
                key="flash"
                className="tw:absolute tw:inset-0 tw:rounded-2xl tw:ring-4 tw:ring-inset tw:ring-[#a78bfa] tw:anim:animate-vignette"
              />
            )}
            <p
              key={'cap' + step}
              className="tw:absolute tw:inset-x-3 tw:bottom-4 tw:m-0 tw:truncate tw:rounded-lg tw:bg-black/65 tw:px-2.5 tw:py-1 tw:text-center tw:text-[11px] tw:font-semibold tw:text-white tw:anim:animate-fade-in"
            >
              {CAPTIONS[step % CAPTIONS.length]}
            </p>
            <div className="tw:absolute tw:inset-x-0 tw:bottom-0 tw:h-1 tw:bg-white/15">
              <div
                className="tw:h-full tw:bg-[#a78bfa] tw:transition-[width] tw:duration-[1400ms] tw:ease-linear"
                style={{width: progress + '%'}}
              />
            </div>
          </div>
          {/* Notes appear as the lecture plays. */}
          <div className="tw:flex tw:flex-col tw:gap-2">
            <span className="tw:text-[10px] tw:font-black tw:uppercase tw:tracking-widest tw:text-accent">
              Notes · auto
            </span>
            {NOTES.map((note, i) =>
              step > i ? (
                <div
                  key={note.title}
                  className="tw:flex tw:items-start tw:gap-2 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:p-2 tw:anim:animate-card-in"
                >
                  <span className="tw:text-sm">{note.icon}</span>
                  <span className="tw:min-w-0">
                    <strong className="tw:block tw:truncate tw:text-xs tw:text-ink">{note.title}</strong>
                    <span className="tw:block tw:truncate tw:text-[11px] tw:text-muted">{note.text}</span>
                  </span>
                </div>
              ) : (
                <div
                  key={note.title}
                  className="tw:h-[46px] tw:rounded-xl tw:bg-[linear-gradient(90deg,var(--surface-subtle),var(--lavender),var(--surface-subtle))] tw:bg-[length:200%_100%] tw:anim:animate-shine"
                />
              ),
            )}
          </div>
        </div>
      </div>
      {/* Floating toasts around the window. */}
      {step >= 3 && (
        <div
          key={'shot' + step}
          className="tw:absolute tw:-left-4 tw:top-1/2 tw:flex tw:items-center tw:gap-2 tw:rounded-2xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-3 tw:py-2 tw:text-xs tw:font-bold tw:text-ink tw:shadow-xl tw:anim:animate-pop-in"
        >
          <span className="tw:grid tw:size-6 tw:place-items-center tw:rounded-lg tw:bg-lavender tw:text-accent">
            <PlayerIcon name="camera" size={14} />
          </span>
          Slide captured
        </div>
      )}
      <div className="tw:absolute tw:-right-3 tw:-top-4 tw:flex tw:items-center tw:gap-1.5 tw:rounded-full tw:bg-accent tw:px-3 tw:py-1.5 tw:text-xs tw:font-black tw:text-on-accent tw:shadow-lg tw:anim:animate-float">
        ✦ +{10 + step * 5} XP
      </div>
    </div>
  );
}

const FEATURES: {icon: ReactNode; title: string; text: string; tone: string}[] = [
  {
    icon: '🎙️',
    title: 'Auto transcript',
    text: 'Whisper runs on your device, or Gemini in the cloud. No captions needed.',
    tone: 'tw:from-accent/25',
  },
  {
    icon: '🧭',
    title: 'Smart chapters',
    text: 'The lecture splits into topics you can jump between.',
    tone: 'tw:from-good/25',
  },
  {
    icon: '📸',
    title: 'Slide capture',
    text: 'One key saves the slide on screen into your notes.',
    tone: 'tw:from-warn/25',
  },
  {
    icon: '🎬',
    title: 'Binge a course',
    text: 'Drop a whole folder. It plays in order and remembers where you stopped.',
    tone: 'tw:from-bad/20',
  },
];

export function CinemaFeatures() {
  return (
    <ul
      className="tw:m-0 tw:grid tw:list-none tw:gap-3 tw:p-0 tw:sm:grid-cols-2 tw:xl:grid-cols-4"
      aria-label="What NoteStream Player does"
    >
      {FEATURES.map((feature, i) => (
        <li
          key={feature.title}
          style={{animationDelay: 120 + i * 90 + 'ms'} as CSSProperties}
          className={
            'tw:group tw:relative tw:overflow-hidden tw:rounded-2xl tw:border-2 tw:border-solid tw:border-line tw:bg-linear-to-br tw:to-surface tw:p-4 tw:transition tw:duration-300 tw:hover:-translate-y-1 tw:hover:border-accent/60 tw:hover:shadow-xl tw:anim:animate-card-in ' +
            feature.tone
          }
        >
          <span
            aria-hidden="true"
            className="tw:mb-3 tw:grid tw:size-11 tw:place-items-center tw:rounded-xl tw:bg-surface tw:text-2xl tw:shadow-sm tw:transition tw:duration-300 tw:group-hover:-rotate-6 tw:group-hover:scale-110"
          >
            {feature.icon}
          </span>
          <strong className="tw:block tw:text-base tw:font-extrabold tw:text-ink">{feature.title}</strong>
          <span className="tw:mt-1 tw:block tw:text-sm tw:leading-relaxed tw:text-muted">{feature.text}</span>
        </li>
      ))}
    </ul>
  );
}
