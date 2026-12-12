/**
 * Motion for the side panel's idle hero, in the same spirit as the NoteStream Player landing: a headline that
 * rotates word by word, and a one-line ticker that acts out a caption turning into a note. Decorative motion
 * stops when Reduce motion is on (the first headline and a finished note stay on screen).
 */
import type {CSSProperties} from 'react';
import {useStep} from '../../common/use-step.ts';

const HEADLINES = [
  ['Turn', 'any', 'lecture', 'into', 'notes', 'you’ll', 'actually', 'use'],
  ['Press', 'play.', 'We', 'take', 'the', 'notes.'],
  ['Watch', 'less.', 'Remember', 'more.'],
  ['Any', 'video.', 'Instant', 'flashcards.'],
] as const;

/**
 * Every phrase sits in the same grid cell, the idle ones invisible, so the card is as tall as the longest
 * phrase and nothing below it jumps when the words change.
 */
export function HeroHeadline() {
  const index = useStep(HEADLINES.length, 4600, 0);
  return (
    <h2 id="title" className="hero-headline">
      <span className="tw:sr-only">{HEADLINES[index].join(' ')}</span>
      {HEADLINES.map((words, phrase) => (
        <span
          key={phrase === index ? 'on' + index : phrase}
          aria-hidden="true"
          className={phrase === index ? 'hero-phrase is-on' : 'hero-phrase'}
        >
          {words.map((word, i) => (
            <span
              key={i}
              style={{'--i': i} as CSSProperties}
              className={i >= words.length - 2 ? 'hero-word is-accent' : 'hero-word'}
            >
              {word}
            </span>
          ))}
        </span>
      ))}
    </h2>
  );
}

const BEATS = [
  {kind: 'caption', text: '“A hash map stores key → value pairs…”'},
  {kind: 'caption', text: '“Lookups take constant time on average.”'},
  {kind: 'note', text: 'Hash maps · O(1) average lookup'},
  {kind: 'caption', text: '“Collisions are handled by chaining…”'},
  {kind: 'note', text: 'Flashcard · What is a load factor?'},
] as const;

/** A miniature of what happens while a lecture plays: captions stream in, notes appear. Decorative. */
export function HeroTicker() {
  const step = useStep(BEATS.length, 1900, 2);
  const beat = BEATS[step];
  return (
    <div className="hero-ticker" aria-hidden="true">
      <span className={beat.kind === 'note' ? 'hero-ticker-badge is-note' : 'hero-ticker-badge'}>
        {beat.kind === 'note' ? (
          '📌 Note'
        ) : (
          <>
            <span className="hero-ticker-dot" />
            Live
          </>
        )}
      </span>
      <span key={step} className="hero-ticker-text">
        {beat.text}
      </span>
    </div>
  );
}
