import {useState} from 'react';
import type {MouseEvent, ReactNode} from 'react';
import {timestamp, videoLink} from '../../../backend/domain/transcript.ts';

export function FormattedText({text}: {text?: string}) {
  if (!text) return null;
  const parts: ReactNode[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+?\*\*)/g;
  let lastIndex = 0;
  let match;
  let key = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) parts.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      parts.push(
        <code key={key++} className="inline-code">
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      parts.push(
        <strong key={key++} className="key-phrase">
          {token.slice(2, -2)}
        </strong>,
      );
    }
    lastIndex = pattern.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

export interface TimeLinkProps {
  videoId: string;
  start: number;
  title?: string;
  label?: string;
  onJump?: (start: number) => void | Promise<unknown>;
}

export function TimeLink({videoId, start, title, label, onJump}: TimeLinkProps) {
  const [pulsing, setPulsing] = useState(false);
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (!onJump || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setPulsing(true);
    void onJump(start);
  }
  return (
    <a
      className={pulsing ? 'time is-pulsing' : 'time'}
      href={videoLink(videoId, start)}
      target="_blank"
      rel="noopener noreferrer"
      title={title}
      aria-label={label}
      onClick={follow}
      onAnimationEnd={() => setPulsing(false)}
    >
      {timestamp(start)}
    </a>
  );
}
