import {createElement, useEffect, useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {ThemeArtwork} from './theme-artwork.tsx';
import {getThemeSkin} from '../theme-skins.ts';
import type {ThemeFxEngine} from './engine.ts';
import {paletteFor, sceneFor} from './scenes.ts';
import {collectObstacles, findFreeTiles} from './free-space.ts';
import {TRIGGER_EVENT} from './trigger.ts';
import type {FreeSpace, SceneConfig, Surface} from './types.ts';

const TILE_SIZES: Record<Surface, {minWidth: number; maxWidth: number; maxTiles: number}> = {
  player: {minWidth: 200, maxWidth: 380, maxTiles: 3},
  panel: {minWidth: 160, maxWidth: 280, maxTiles: 2},
  study: {minWidth: 180, maxWidth: 340, maxTiles: 3},
};

/** With no input for this long, and nothing playing, the scene freezes on its last frame. */
export const IDLE_MS = 45_000;
interface Options {
  /** Player surface: whether the lecture is playing. Playing keeps the scene alive without input. */
  playing?: boolean;
  /** Called once when sustained poor frame rate forces the scene down from Full. */
  onDegrade?: () => void;
}

/** Length of the full-page sweep, letterbox included. */
const SWEEP_MS = 1100;

/**
 * Mounts the ambient scene for one surface. It follows `data-skin` and `data-fx` on <html>, which the
 * reading-prefs pipeline sets (including seasonal changes and cross-tab sync), so it needs no props for theme.
 * Off loads nothing; reduced motion shows a still CSS scene; Low/Full lazy-load the engine chunk.
 */
export function useThemeFx(surface: Surface, {playing = false, onDegrade}: Options = {}) {
  const engineRef = useRef<ThemeFxEngine | null>(null);
  const playingRef = useRef(playing);
  const degradeRef = useRef(onDegrade);
  const activityRef = useRef<() => void>(() => {});
  degradeRef.current = onDegrade;

  useEffect(() => {
    const root = document.documentElement;
    const layer = document.createElement('div');
    layer.className = 'theme-fx-layer';
    layer.dataset.surface = surface;
    layer.setAttribute('aria-hidden', 'true');
    const identity = document.createElement('div');
    identity.className = 'theme-identity-layer';
    layer.append(identity);
    const identityRoot = createRoot(identity);
    let artKey = '';
    let artVersion = 0;
    let canvas: HTMLCanvasElement | null = null;
    let skinId: string | undefined;
    let loading = 0;
    let lastInput = performance.now();
    let disposed = false;
    const space: FreeSpace = {tiles: [], version: 0};
    let tracking = false;
    let spaceTimer = 0;
    let lastSpaceAt = 0;
    let lastSweepAt = 0;
    let activeScene: SceneConfig | null = null;

    function measureSpace() {
      spaceTimer = 0;
      if (!tracking || disposed || document.hidden) return;
      lastSpaceAt = performance.now();
      const viewport = {width: innerWidth, height: innerHeight};
      const tiles = findFreeTiles(
        viewport.width,
        viewport.height,
        collectObstacles(document.body, layer, viewport),
        TILE_SIZES[surface],
      );
      if (JSON.stringify(tiles) !== JSON.stringify(space.tiles)) {
        space.tiles = tiles;
        space.version++;
      }
    }
    function scheduleSpace() {
      if (!tracking || spaceTimer) return;
      spaceTimer = window.setTimeout(measureSpace, Math.max(400, 1500 - (performance.now() - lastSpaceAt)));
    }
    const layoutObserver = new MutationObserver(records => {
      if (records.some(record => !layer.contains(record.target))) scheduleSpace();
    });
    function setTracking(on: boolean) {
      if (on === tracking) return;
      tracking = on;
      if (on) {
        layoutObserver.observe(document.body, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['class', 'hidden', 'open', 'style'],
        });
        scheduleSpace();
      } else {
        layoutObserver.disconnect();
        clearTimeout(spaceTimer);
        spaceTimer = 0;
        space.tiles = [];
        space.version++;
      }
    }
    /** Full-page cinematic sweep for scenes that define one. Skipped for reduced motion and throttled. */
    function sweep() {
      const kind = activeScene?.transition;
      const mode = root.dataset.fx;
      if (
        !kind ||
        !mode ||
        mode === 'off' ||
        mode === 'static' ||
        document.hidden ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return;
      const now = performance.now();
      if (now - lastSweepAt < 1200) return;
      lastSweepAt = now;
      playSweep(kind);
    }
    /**
     * Drives the sweep from wall-clock time rather than CSS animations: a tab that stops painting (background,
     * occluded) would freeze a CSS animation mid-way and park the bright bands over the text. Here, a late
     * frame simply finds the sweep finished and removes it.
     */
    function playSweep(kind: NonNullable<SceneConfig['transition']>) {
      const el = document.createElement('div');
      el.className = 'theme-fx-transition';
      el.dataset.kind = kind;
      el.setAttribute('aria-hidden', 'true');
      const bands = [0, 90, 170].map(delay => {
        const band = document.createElement('i');
        el.append(band);
        return {band, delay};
      });
      document.body.append(el);
      const start = performance.now();
      const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
      const frame = () => {
        const t = performance.now() - start;
        if (t >= SWEEP_MS || !el.isConnected) {
          el.remove();
          return;
        }
        const box = t / SWEEP_MS;
        el.style.setProperty('--fx-letterbox', String(box < 0.3 ? box / 0.3 : box > 0.7 ? (1 - box) / 0.3 : 1));
        for (const {band, delay} of bands)
          band.style.setProperty('--fx-band', String(ease(Math.min(1, Math.max(0, (t - delay) / 950)))));
        requestAnimationFrame(frame);
      };
      frame();
      setTimeout(() => el.remove(), SWEEP_MS + 100);
    }

    function destroyEngine() {
      engineRef.current?.destroy();
      engineRef.current = null;
      canvas?.remove();
      canvas = null;
      skinId = undefined;
      loading++;
    }

    function sync() {
      const skin = getThemeSkin(root.dataset.skin);
      const mode = root.dataset.fx;
      const scene = skin ? sceneFor(skin.id) : null;
      const entering = scene !== activeScene;
      activeScene = scene;
      const nextArtKey = `${skin?.id ?? ''}:${mode}`;
      if (nextArtKey !== artKey) {
        artKey = nextArtKey;
        identityRoot.render(
          skin && mode && mode !== 'off'
            ? createElement(ThemeArtwork, {skin: skin.id, animated: mode !== 'static', key: `${skin.id}:${artVersion}`})
            : null,
        );
      }
      setTracking(
        Boolean(
          scene && mode && mode !== 'off' && mode !== 'static' && scene.layers.some(l => l.module === 'cinema-clips'),
        ),
      );
      if (entering && scene) sweep();
      if (!skin || !scene || !mode || mode === 'off') {
        destroyEngine();
        layer.classList.remove('is-ready');
        layer.remove();
        return;
      }
      if (!layer.isConnected) document.body.prepend(layer);
      layer.dataset.mode = mode;
      layer.dataset.skin = skin.id;
      layer.style.setProperty('--fx-static', scene.staticScene);
      layer.style.setProperty('--fx-vignette', String(scene.scrim.vignette));
      layer.style.setProperty('--fx-under-text', String(scene.scrim.underText));
      requestAnimationFrame(() => layer.classList.add('is-ready'));
      if (mode === 'static') {
        destroyEngine();
        return;
      }

      const level = mode === 'full' ? 'full' : 'low';
      const engine = engineRef.current;
      if (engine) {
        engine.setLevel(level);
        if (skinId !== skin.id) {
          skinId = skin.id;
          engine.setScene(scene, paletteFor(skin));
        }
        return;
      }
      const token = ++loading;
      void import('./engine.ts').then(({ThemeFxEngine}) => {
        if (disposed || token !== loading) return;
        canvas = document.createElement('canvas');
        canvas.className = 'theme-fx-canvas';
        layer.insertBefore(canvas, identity);
        const created = new ThemeFxEngine({
          canvas,
          surface,
          space,
          onDegrade: () => degradeRef.current?.(),
        });
        engineRef.current = created;
        created.setLevel(level);
        created.setPlaying(playingRef.current);
        if (document.hidden) created.pause('hidden');
        if (document.fullscreenElement) created.pause('fullscreen');
        skinId = skin.id;
        created.setScene(scene, paletteFor(skin));
        // The newest state may have changed while the chunk loaded.
        sync();
      });
    }

    const observer = new MutationObserver(sync);
    observer.observe(root, {attributes: true, attributeFilter: ['data-skin', 'data-fx']});

    const syncArtPause = () => {
      layer.dataset.paused = String(
        document.hidden ||
          Boolean(document.fullscreenElement) ||
          (!playingRef.current && performance.now() - lastInput > IDLE_MS),
      );
    };
    const onVisibility = () => {
      syncArtPause();
      if (document.hidden) engineRef.current?.pause('hidden');
      else engineRef.current?.resume('hidden');
    };
    const onFullscreen = () => {
      syncArtPause();
      if (document.fullscreenElement) engineRef.current?.pause('fullscreen');
      else engineRef.current?.resume('fullscreen');
    };
    const onResize = () => {
      engineRef.current?.resize();
      scheduleSpace();
    };
    const onScroll = () => scheduleSpace();
    const onActivity = () => {
      lastInput = performance.now();
      syncArtPause();
      engineRef.current?.resume('idle');
    };
    activityRef.current = onActivity;
    const onPointer = (event: PointerEvent) => {
      onActivity();
      engineRef.current?.setPointer(event.clientX, event.clientY, true);
    };
    const onLeave = () => engineRef.current?.setPointer(0, 0, false);
    const onTrigger = (event: Event) => {
      const name = (event as CustomEvent<string>).detail;
      if (typeof name === 'string') {
        onActivity();
        engineRef.current?.trigger(name);
        if (name === 'milestone' || name === 'lecture-start') {
          const skin = getThemeSkin(root.dataset.skin);
          if (skin && (root.dataset.fx === 'low' || root.dataset.fx === 'full')) {
            identityRoot.render(
              createElement(ThemeArtwork, {skin: skin.id, animated: true, key: `${skin.id}:${++artVersion}`}),
            );
          }
        }
        if (name === 'lecture-start' || name === 'transition') sweep();
      }
    };
    const idleTimer = setInterval(() => {
      syncArtPause();
      if (!playingRef.current && performance.now() - lastInput > IDLE_MS) engineRef.current?.pause('idle');
    }, 5_000);

    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('fullscreenchange', onFullscreen);
    document.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, {passive: true, capture: true});
    window.addEventListener('pointermove', onPointer, {passive: true});
    window.addEventListener(TRIGGER_EVENT, onTrigger);
    for (const type of ['keydown', 'wheel', 'scroll', 'pointerdown', 'touchstart'] as const) {
      window.addEventListener(type, onActivity, {passive: true, capture: true});
    }
    sync();
    syncArtPause();

    return () => {
      disposed = true;
      observer.disconnect();
      clearInterval(idleTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      document.removeEventListener('fullscreenchange', onFullscreen);
      document.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, {capture: true});
      setTracking(false);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener(TRIGGER_EVENT, onTrigger);
      for (const type of ['keydown', 'wheel', 'scroll', 'pointerdown', 'touchstart'] as const) {
        window.removeEventListener(type, onActivity, {capture: true});
      }
      destroyEngine();
      layer.remove();
      queueMicrotask(() => identityRoot.unmount());
    };
  }, [surface]);

  useEffect(() => {
    playingRef.current = playing;
    engineRef.current?.setPlaying(playing);
    if (playing) activityRef.current();
  }, [playing]);
}
