import type { Rect } from './types';

export interface DetectOptions {
  /** 亮度阈值，低于此值视为有墨迹 */
  threshold?: number;
  /** 一行/一列至少要有多少个墨迹像素才算内容（过滤噪点） */
  minInk?: number;
  /** 向外扩张的安全距离，单位毫米 */
  padMm?: number;
}

export interface DetectResult {
  /** 裁切框，单位毫米，相对源页面左上角 */
  rect: Rect;
  /** ok = 找到内容边界；full = 整页几乎全是内容，无需裁切；failed = 未找到内容 */
  status: 'ok' | 'full' | 'failed';
}

/**
 * 从 RGBA 位图里找票面有效区域的边界。
 * 做法是按行、按列做墨迹投影，先取最外层的非空行与列，再向外扩一圈安全距离。
 * 纯函数，只依赖像素数据，方便在没有浏览器的环境里跑回归。
 */
export function detectContentBox(
  rgba: Uint8ClampedArray | Uint8Array,
  widthPx: number,
  heightPx: number,
  pageWidthMm: number,
  pageHeightMm: number,
  opts: DetectOptions = {},
): DetectResult {
  const threshold = opts.threshold ?? 248;
  const minInk = opts.minInk ?? 3;
  const padMm = opts.padMm ?? 2;

  const full: Rect = { x: 0, y: 0, w: pageWidthMm, h: pageHeightMm };

  const rowInk = new Uint32Array(heightPx);
  const colInk = new Uint32Array(widthPx);

  for (let y = 0; y < heightPx; y++) {
    const rowStart = y * widthPx * 4;
    for (let x = 0; x < widthPx; x++) {
      const i = rowStart + x * 4;
      const a = rgba[i + 3];
      if (a < 8) continue;
      // 用三通道最大值做亮度近似，避免逐通道加权带来的浮点开销
      const r = rgba[i];
      const g = rgba[i + 1];
      const b = rgba[i + 2];
      const lum = r > g ? (r > b ? r : b) : g > b ? g : b;
      if (lum < threshold) {
        rowInk[y]++;
        colInk[x]++;
      }
    }
  }

  let top = -1;
  let bottom = -1;
  for (let y = 0; y < heightPx; y++) {
    if (rowInk[y] >= minInk) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  let left = -1;
  let right = -1;
  for (let x = 0; x < widthPx; x++) {
    if (colInk[x] >= minInk) {
      if (left < 0) left = x;
      right = x;
    }
  }

  if (top < 0 || left < 0) {
    return { rect: full, status: 'failed' };
  }

  const mmPerPxX = pageWidthMm / widthPx;
  const mmPerPxY = pageHeightMm / heightPx;

  // 像素边界 → 毫米，再向外扩安全距离并夹到页面内
  let x0 = left * mmPerPxX - padMm;
  let y0 = top * mmPerPxY - padMm;
  let x1 = (right + 1) * mmPerPxX + padMm;
  let y1 = (bottom + 1) * mmPerPxY + padMm;
  x0 = clamp(x0, 0, pageWidthMm);
  y0 = clamp(y0, 0, pageHeightMm);
  x1 = clamp(x1, 0, pageWidthMm);
  y1 = clamp(y1, 0, pageHeightMm);

  const rect: Rect = {
    x: round2(x0),
    y: round2(y0),
    w: round2(x1 - x0),
    h: round2(y1 - y0),
  };

  const areaRatio = (rect.w * rect.h) / (pageWidthMm * pageHeightMm);
  if (areaRatio < 0.05) {
    // 检测框太小，多半是误判（例如只有一行页眉），退回整页由人工处理
    return { rect: full, status: 'failed' };
  }
  if (areaRatio > 0.965) {
    return { rect: full, status: 'full' };
  }
  return { rect, status: 'ok' };
}

function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
