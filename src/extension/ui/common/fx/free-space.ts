import type {Rect} from './types.ts';

export interface TileOptions {
  /** Grid resolution in CSS px. */
  cell?: number;
  minWidth?: number;
  maxWidth?: number;
  maxTiles?: number;
  /** Clear space kept around content and between tiles. */
  gap?: number;
  /** Width / height of a tile. */
  aspect?: number;
}

/**
 * Finds up to `maxTiles` video-shaped tiles in the parts of a viewport no obstacle covers. Pure, so it is
 * unit-tested without a DOM: each pass takes the largest empty rectangle that fits a tile, centres a tile in
 * it and blocks that area before the next pass.
 */
export function findFreeTiles(
  width: number,
  height: number,
  obstacles: readonly Rect[],
  options: TileOptions = {},
): Rect[] {
  const {cell = 16, minWidth = 176, maxWidth = 360, maxTiles = 3, gap = 20, aspect = 16 / 9} = options;
  const cols = Math.floor(width / cell);
  const rows = Math.floor(height / cell);
  if (cols <= 0 || rows <= 0) return [];
  const blocked = new Uint8Array(cols * rows);
  const block = (r: Rect, pad: number) => {
    const c0 = Math.max(0, Math.floor((r.x - pad) / cell));
    const c1 = Math.min(cols, Math.ceil((r.x + r.w + pad) / cell));
    const r0 = Math.max(0, Math.floor((r.y - pad) / cell));
    const r1 = Math.min(rows, Math.ceil((r.y + r.h + pad) / cell));
    for (let row = r0; row < r1; row++) blocked.fill(1, row * cols + c0, row * cols + Math.max(c0, c1));
  };
  for (const obstacle of obstacles) block(obstacle, gap);
  // Keep tiles off the very edge of the window.
  block({x: 0, y: 0, w: width, h: gap / 2}, 0);
  block({x: 0, y: height - gap / 2, w: width, h: gap}, 0);
  block({x: 0, y: 0, w: gap / 2, h: height}, 0);
  block({x: width - gap / 2, y: 0, w: gap, h: height}, 0);

  const minCols = Math.ceil(minWidth / cell);
  const minRows = Math.ceil(minWidth / aspect / cell);
  const tiles: Rect[] = [];
  const heights = new Int32Array(cols);
  for (let pass = 0; pass < maxTiles; pass++) {
    heights.fill(0);
    let best: {col: number; row: number; w: number; h: number; area: number} | null = null;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) heights[col] = blocked[row * cols + col] ? 0 : heights[col] + 1;
      // Largest-rectangle-in-histogram: every maximal empty rectangle ending on this row is visited once.
      const stack: number[] = [];
      for (let col = 0; col <= cols; col++) {
        const h = col === cols ? 0 : heights[col];
        while (stack.length && heights[stack[stack.length - 1]] >= h) {
          const top = stack.pop()!;
          const rectH = heights[top];
          const left = stack.length ? stack[stack.length - 1] + 1 : 0;
          const rectW = col - left;
          if (rectW >= minCols && rectH >= minRows) {
            // Score by the tile that would fit, so a long thin strip never beats a usable block.
            const fitW = Math.min(rectW, rectH * aspect);
            const area = (fitW * fitW) / aspect;
            if (!best || area > best.area) best = {col: left, row: row - rectH + 1, w: rectW, h: rectH, area};
          }
        }
        stack.push(col);
      }
    }
    if (!best) break;
    const boxW = best.w * cell;
    const boxH = best.h * cell;
    const w = Math.min(maxWidth, boxW, boxH * aspect);
    const h = w / aspect;
    if (w < minWidth) break;
    const tile = {
      x: Math.round(best.col * cell + (boxW - w) / 2),
      y: Math.round(best.row * cell + (boxH - h) / 2),
      w: Math.round(w),
      h: Math.round(h),
    };
    tiles.push(tile);
    block(tile, gap * 2);
  }
  return tiles;
}

const MEDIA_TAGS = new Set([
  'IMG',
  'VIDEO',
  'CANVAS',
  'svg',
  'SVG',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'BUTTON',
  'IFRAME',
  'PROGRESS',
  'PICTURE',
]);

function hasOwnText(el: Element) {
  for (const node of el.childNodes) if (node.nodeType === 3 && node.textContent?.trim()) return true;
  return false;
}

function paintsBox(style: CSSStyleDeclaration) {
  const bg = style.backgroundColor;
  const alpha = /rgba?\([^)]*?,\s*([\d.]+)\s*\)/.exec(bg);
  const visibleBg = bg !== 'transparent' && !(alpha && Number(alpha[1]) < 0.08) && !/^rgba\(0, 0, 0, 0\)$/.test(bg);
  return (
    visibleBg ||
    style.backgroundImage !== 'none' ||
    style.boxShadow !== 'none' ||
    (parseFloat(style.borderTopWidth) > 0 && style.borderTopStyle !== 'none') ||
    (parseFloat(style.borderLeftWidth) > 0 && style.borderLeftStyle !== 'none')
  );
}

/** Everything on screen a tile must not sit behind: text, media, controls and painted boxes. */
export function collectObstacles(
  root: ParentNode,
  exclude: Element | null,
  viewport: {width: number; height: number},
): Rect[] {
  const out: Rect[] = [];
  const screenArea = viewport.width * viewport.height;
  for (const el of root.querySelectorAll('*')) {
    if (exclude?.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (
      r.width < 2 ||
      r.height < 2 ||
      r.bottom <= 0 ||
      r.right <= 0 ||
      r.top >= viewport.height ||
      r.left >= viewport.width
    )
      continue;
    let content = MEDIA_TAGS.has(el.tagName) || hasOwnText(el);
    if (!content) {
      // A page-sized shell is the backdrop itself, not content.
      if (r.width * r.height > screenArea * 0.9) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.opacity === '0') continue;
      content = paintsBox(style);
    }
    if (content) out.push({x: r.left, y: r.top, w: r.width, h: r.height});
  }
  return out;
}
