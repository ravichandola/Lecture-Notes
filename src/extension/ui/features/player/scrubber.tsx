import {useEffect, useMemo, useRef, useState} from 'react';
import type {PointerEvent as ReactPointerEvent} from 'react';
import type {Chapter} from '../../../backend/domain/lecture.ts';
import {chapterAt, timestamp} from '../../../backend/domain/transcript.ts';
import {chapterSegments, clampTime} from './player-helpers.ts';

export interface TimelineMarker {
  start: number;
  label: string;
  kind: 'frame' | 'bookmark';
}

interface ScrubberProps {
  videoUrl: string;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  chapters: readonly Chapter[];
  markers: readonly TimelineMarker[];
  onSeek: (time: number) => void;
}

export function Scrubber({videoUrl, currentTime, duration, bufferedEnd, chapters, markers, onSeek}: ScrubberProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const thumbCacheRef = useRef(new Map<number, string>());
  const pendingTimeRef = useRef<number | null>(null);
  const seekingPreviewRef = useRef(false);

  const [hover, setHover] = useState<{time: number; xPct: number; image?: string} | null>(null);
  const [dragging, setDragging] = useState(false);

  const segments = useMemo(() => chapterSegments(chapters, duration), [chapters, duration]);

  useEffect(() => {
    thumbCacheRef.current.clear();
    setHover(null);
  }, [videoUrl]);

  const drawPreviewFrame = (targetTime: number) => {
    const rounded = Math.round(targetTime * 2) / 2;
    const cached = thumbCacheRef.current.get(rounded);
    if (cached) {
      setHover(prev => (prev && Math.abs(prev.time - targetTime) < 2 ? {...prev, image: cached} : prev));
      return;
    }
    const video = previewVideoRef.current;
    if (!video || !video.videoWidth || video.readyState < 1) return;
    pendingTimeRef.current = rounded;
    if (!seekingPreviewRef.current) {
      seekingPreviewRef.current = true;
      video.currentTime = rounded;
    }
  };

  const handlePreviewSeeked = () => {
    const video = previewVideoRef.current;
    const canvas = previewCanvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      seekingPreviewRef.current = false;
      return;
    }
    try {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        const key = Math.round(video.currentTime * 2) / 2;
        const cache = thumbCacheRef.current;
        if (cache.size >= 40) {
          const oldest = cache.keys().next().value;
          if (oldest !== undefined) cache.delete(oldest);
        }
        cache.set(key, dataUrl);
        setHover(prev => (prev && Math.abs(prev.time - key) < 2 ? {...prev, image: dataUrl} : prev));
      }
    } catch {
      // Ignore transient frame read failures.
    }

    const queued = pendingTimeRef.current;
    if (queued !== null && Math.abs(queued - video.currentTime) >= 0.4) {
      pendingTimeRef.current = null;
      video.currentTime = queued;
    } else {
      pendingTimeRef.current = null;
      seekingPreviewRef.current = false;
    }
  };

  function timeFromPointer(clientX: number): {time: number; xPct: number} {
    const el = trackRef.current;
    if (!el || duration <= 0) return {time: 0, xPct: 0};
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return {time: clampTime(ratio * duration, duration), xPct: ratio * 100};
  }

  function updateHover(clientX: number) {
    if (duration <= 0) return;
    const {time, xPct} = timeFromPointer(clientX);
    const cached = thumbCacheRef.current.get(Math.round(time * 2) / 2);
    setHover({time, xPct, image: cached});
    drawPreviewFrame(time);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (duration <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    const {time, xPct} = timeFromPointer(event.clientX);
    onSeek(time);
    setHover({time, xPct, image: thumbCacheRef.current.get(Math.round(time * 2) / 2)});
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    updateHover(event.clientX);
    if (dragging) {
      const {time} = timeFromPointer(event.clientX);
      onSeek(time);
    }
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (dragging) {
      setDragging(false);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    }
  }

  const hoverChapter = hover && chapters.length ? chapterAt(chapters, hover.time)?.title : '';
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={trackRef}
      id="player-seek-bar"
      className={dragging ? 'player-scrubber is-dragging' : 'player-scrubber'}
      role="slider"
      aria-label="Seek video"
      aria-valuemin={0}
      aria-valuemax={Math.floor(duration)}
      aria-valuenow={Math.floor(currentTime)}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerEnter={event => updateHover(event.clientX)}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => {
        if (!dragging) setHover(null);
      }}
    >
      <video
        ref={previewVideoRef}
        src={videoUrl}
        muted
        playsInline
        preload="metadata"
        hidden
        onSeeked={handlePreviewSeeked}
      />
      <canvas ref={previewCanvasRef} width={160} height={90} hidden />

      {hover && duration > 0 && (
        <div
          className="player-scrubber-preview"
          style={{left: `clamp(88px, ${hover.xPct}%, calc(100% - 88px))`}}
          aria-hidden="true"
        >
          {hover.image && <img src={hover.image} alt="" />}
          <div className="player-scrubber-preview-meta">
            {hoverChapter && <span className="player-scrubber-preview-chapter">{hoverChapter}</span>}
            <strong>{timestamp(hover.time)}</strong>
          </div>
        </div>
      )}

      <div className="player-scrubber-segments">
        {segments.map(seg => {
          const segLen = Math.max(0.01, seg.end - seg.start);
          const segPlayed = Math.max(0, Math.min(1, (currentTime - seg.start) / segLen)) * 100;
          const segBuf = Math.max(0, Math.min(1, (bufferedEnd - seg.start) / segLen)) * 100;
          const segHover = hover ? Math.max(0, Math.min(1, (hover.time - seg.start) / segLen)) * 100 : 0;
          return (
            <div key={`${seg.start}-${seg.title}`} className="player-scrubber-seg" style={{width: `${seg.widthPct}%`}}>
              <div className="player-scrubber-buffered" style={{width: `${segBuf}%`}} />
              {hover && <div className="player-scrubber-hoverfill" style={{width: `${segHover}%`}} />}
              <div className="player-scrubber-played" style={{width: `${segPlayed}%`}} />
            </div>
          );
        })}

        {duration > 0 &&
          markers.map(marker => (
            <span
              key={`${marker.kind}-${marker.start}`}
              className={`player-timeline-marker is-${marker.kind}`}
              style={{left: `${Math.min(100, Math.max(0, (marker.start / duration) * 100))}%`}}
              title={`${marker.label} (${timestamp(marker.start)})`}
            />
          ))}

        {duration > 0 &&
          [25, 50, 75].map(milestone => (
            <span
              key={milestone}
              aria-hidden="true"
              data-milestone={milestone}
              className={progressPct >= milestone ? 'player-milestone-tick is-reached' : 'player-milestone-tick'}
              style={{left: `${milestone}%`}}
            />
          ))}

        <div className="player-scrubber-thumb" style={{left: `${progressPct}%`}} />
      </div>
    </div>
  );
}
