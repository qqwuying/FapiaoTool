import { useCallback, useEffect, useRef, useState } from 'react';
import { detectCrop, type PdfDoc } from '../render/pdf';
import type { InvoiceItem, Rect } from '../core/types';

interface Props {
  item: InvoiceItem;
  doc: PdfDoc;
  onCancel: () => void;
  onSave: (rect: Rect) => void;
}

/** 框的最小尺寸（毫米），太小会裁出没意义的碎片 */
const MIN_MM = 5;
/** 预览渲染精度 */
const DIALOG_DPI = 120;

type DragMode = 'new' | 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'w' | 'e';

interface DragState {
  mode: DragMode;
  /** 指针按下时的页面坐标（毫米） */
  px: number;
  py: number;
  /** 按下时的框 */
  start: Rect;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * 单张发票的可视化裁剪：整页渲染 + 拖拽框选保留区域。
 * 适合自动检测失效的特殊票面（行程单、清单、带大段空白的 PDF）。
 */
export function CropDialog({ item, doc, onCancel, onSave }: Props) {
  const [rect, setRect] = useState<Rect>(item.crop);
  const [rendering, setRendering] = useState(true);
  const [detecting, setDetecting] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const [dragging, setDragging] = useState(false);

  const { pageSize } = item;

  /** 渲染整页位图 */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const page = await doc.getPage(item.pageIndex + 1);
        const scale = DIALOG_DPI / 72;
        const vp = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.max(1, Math.round(vp.width));
        canvas.height = Math.max(1, Math.round(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        page.cleanup();
      } catch {
        // 渲染失败保持白底，用户仍可框选
      } finally {
        if (!cancelled) setRendering(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [doc, item.pageIndex]);

  /** 屏幕 px ↔ 页面 mm 换算 */
  const toMm = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      const stage = stageRef.current;
      if (!stage) return { x: 0, y: 0 };
      const box = stage.getBoundingClientRect();
      const x = ((clientX - box.left) / box.width) * pageSize.w;
      const y = ((clientY - box.top) / box.height) * pageSize.h;
      return { x, y };
    },
    [pageSize],
  );

  const clampRect = useCallback(
    (r: Rect): Rect => {
      const x = Math.min(Math.max(0, r.x), pageSize.w - MIN_MM);
      const y = Math.min(Math.max(0, r.y), pageSize.h - MIN_MM);
      const w = Math.min(Math.max(MIN_MM, r.w), pageSize.w - x);
      const h = Math.min(Math.max(MIN_MM, r.h), pageSize.h - y);
      return { x: round2(x), y: round2(y), w: round2(w), h: round2(h) };
    },
    [pageSize],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent, mode: DragMode) => {
      e.preventDefault();
      e.stopPropagation();
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      const p = toMm(e.clientX, e.clientY);
      dragRef.current = { mode, px: p.x, py: p.y, start: rect };
      setDragging(true);
    },
    [rect, toMm],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      const p = toMm(e.clientX, e.clientY);
      const s = drag.start;
      const dx = p.x - drag.px;
      const dy = p.y - drag.py;

      if (drag.mode === 'move') {
        setRect(clampRect({ ...s, x: s.x + dx, y: s.y + dy }));
        return;
      }
      if (drag.mode === 'new') {
        const x0 = Math.min(drag.px, p.x);
        const y0 = Math.min(drag.py, p.y);
        const x1 = Math.max(drag.px, p.x);
        const y1 = Math.max(drag.py, p.y);
        setRect(clampRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
        return;
      }

      // 手柄：按方向拉伸对应边
      let { x, y, w, h } = s;
      if (drag.mode.includes('w')) {
        const nx = Math.min(s.x + dx, s.x + s.w - MIN_MM);
        w = s.w + (s.x - nx);
        x = nx;
      }
      if (drag.mode.includes('e')) w = Math.max(MIN_MM, s.w + dx);
      if (drag.mode.includes('n')) {
        const ny = Math.min(s.y + dy, s.y + s.h - MIN_MM);
        h = s.h + (s.y - ny);
        y = ny;
      }
      if (drag.mode.includes('s')) h = Math.max(MIN_MM, s.h + dy);
      setRect(clampRect({ x, y, w, h }));
    },
    [clampRect, toMm],
  );

  const endDrag = useCallback(() => {
    dragRef.current = null;
    setDragging(false);
  }, []);

  const autoDetect = useCallback(async () => {
    setDetecting(true);
    try {
      const result = await detectCrop(doc, item.pageIndex, pageSize);
      if (result.status !== 'failed') setRect(result.rect);
    } finally {
      setDetecting(false);
    }
  }, [doc, item.pageIndex, pageSize]);

  const save = useCallback(() => onSave(rect), [rect, onSave]);

  /** 框的显示位置（百分比，随窗口缩放自适应） */
  const boxStyle: React.CSSProperties = {
    left: `${(rect.x / pageSize.w) * 100}%`,
    top: `${(rect.y / pageSize.h) * 100}%`,
    width: `${(rect.w / pageSize.w) * 100}%`,
    height: `${(rect.h / pageSize.h) * 100}%`,
  };

  return (
    <div className="modal-backdrop" onMouseDown={dragging ? undefined : onCancel}>
      <div className="modal modal-crop" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>框选裁剪</b>
          <span className="crop-sub">{item.name}</span>
          <button className="modal-close" onClick={onCancel} title="关闭" disabled={dragging}>
            ×
          </button>
        </div>

        <div className="crop-body">
          <div
            className="crop-stage"
            ref={stageRef}
            style={{ aspectRatio: `${pageSize.w} / ${pageSize.h}` }}
            onPointerDown={(e) => onPointerDown(e, 'new')}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerLeave={endDrag}
          >
            <canvas ref={canvasRef} className="crop-canvas" />
            {rendering && <div className="crop-loading">正在渲染页面…</div>}

            <div className="crop-box" style={boxStyle} onPointerDown={(e) => onPointerDown(e, 'move')}>
              <span className="crop-dim">
                {rect.w.toFixed(1)} × {rect.h.toFixed(1)} mm
              </span>
              {(
                [
                  ['nw', 'nw'], ['n', 'n'], ['ne', 'ne'],
                  ['w', 'w'], ['e', 'e'],
                  ['sw', 'sw'], ['s', 's'], ['se', 'se'],
                ] as const
              ).map(([mode, cls]) => (
                <div
                  key={cls}
                  className={`crop-handle ${cls}`}
                  onPointerDown={(e) => onPointerDown(e, mode)}
                />
              ))}
            </div>
          </div>
          <div className="crop-hint">
            在框外拖拽画新框 · 拖框移动位置 · 拖手柄调整大小
          </div>
        </div>

        <div className="modal-foot crop-foot">
          <div className="crop-tools">
            <button className="btn ghost small" onClick={autoDetect} disabled={detecting || rendering}>
              {detecting ? '检测中…' : '自动检测'}
            </button>
            <button
              className="btn ghost small"
              onClick={() => setRect({ x: 0, y: 0, w: pageSize.w, h: pageSize.h })}
            >
              恢复整页
            </button>
          </div>
          <div className="crop-actions">
            <button className="btn ghost" onClick={onCancel} disabled={dragging}>
              取消
            </button>
            <button className="btn" onClick={save} disabled={rendering || dragging}>
              保存裁剪
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
