import { useEffect, useMemo, useRef } from 'react';
import { footerText } from '../core/layout';
import type { InvoiceItem, LayoutResult, PageSetup, PlacedInvoice } from '../core/types';

interface Props {
  layout: LayoutResult;
  items: InvoiceItem[];
  setup: PageSetup;
  bitmaps: Map<string, HTMLCanvasElement>;
  bitmapVersion: number;
  selectedId: string | null;
  /** 合计金额，用于页脚 */
  total: number;
  /** 点列表时要求预览滚到某一页，token 变化即触发 */
  focus: { page: number; token: number };
  onSelect: (id: string) => void;
  onImport: () => void;
}

export function A4Preview({
  layout,
  items,
  setup,
  bitmaps,
  bitmapVersion,
  selectedId,
  total,
  focus,
  onSelect,
  onImport,
}: Props) {
  const itemMap = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 在列表里点一张发票，预览跳到它所在的那一页
  useEffect(() => {
    if (!focus.token) return;
    const pages = scrollRef.current?.querySelectorAll('.page-wrap');
    pages?.[focus.page]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [focus.token, focus.page]);

  // 自己接管滚轮：指针落在发票画布或纸张上时，浏览器偶尔不会把滚轮冒泡给滚动容器，
  // 表现为"滚轮没反应、拖一下滚动条之后又正常"，这里统一转发给容器。
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
      const delta = e.deltaY * unit;
      if (delta === 0) return;
      const before = el.scrollTop;
      el.scrollTop = before + delta;
      if (el.scrollTop !== before) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [items.length]);

  if (items.length === 0) {
    return (
      <section className="pane pane-preview">
        <div className="empty-canvas" onClick={onImport}>
          <div className="empty-sheet" />
          <p>还没有发票</p>
          <span>点击这里选择 PDF，或直接把文件拖进窗口</span>
        </div>
      </section>
    );
  }

  return (
    <section className="pane pane-preview">
      <div className="preview-bar">
        <span className="muted">
          共 {layout.pageCount} 页 ·{' '}
          {setup.spacing === 'gap'
            ? `按格间距装箱（约 ${layout.perPage} 张/页）· 水平 ${setup.gap.x} / 垂直 ${setup.gap.y} mm`
            : `每页 ${setup.grid.cols} × ${setup.grid.rows} = ${setup.grid.cols * setup.grid.rows} 张 · 格宽 ${layout.cellW.toFixed(1)} × 格高 ${layout.cellH.toFixed(1)} mm`}
        </span>
      </div>
      <div className="preview-scroll" ref={scrollRef}>
        {layout.pages.map((page) => (
          <div className="page-wrap" key={page.index}>
            <div
              className="paper"
              style={{ aspectRatio: `${setup.paper.w} / ${setup.paper.h}` }}
              onClick={() => onSelect('')}
            >
              {page.items.map((placed) => {
                const item = itemMap.get(placed.itemId);
                if (!item) return null;
                return (
                  <Placed
                    key={placed.itemId}
                    item={item}
                    placed={placed}
                    setup={setup}
                    bitmap={bitmaps.get(item.id)}
                    version={bitmapVersion}
                    selected={selectedId === item.id}
                    onSelect={onSelect}
                  />
                );
              })}
              {setup.footer && (
                <div className="paper-footer">
                  {footerText(page.index, layout.pageCount, page.items.length, total)}
                </div>
              )}
            </div>
            <div className="page-label">
              第 {page.index + 1} 页 / 共 {layout.pageCount} 页
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Placed({
  item,
  placed,
  setup,
  bitmap,
  version,
  selected,
  onSelect,
}: {
  item: InvoiceItem;
  placed: PlacedInvoice;
  setup: PageSetup;
  bitmap?: HTMLCanvasElement;
  version: number;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    // 约 150 dpi 的位图，CSS 负责缩放到实际显示尺寸
    const w = Math.max(1, Math.round(placed.w * 6));
    const h = Math.max(1, Math.round(placed.h * 6));
    if (cv.width !== w) cv.width = w;
    if (cv.height !== h) cv.height = h;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    if (bitmap) ctx.drawImage(bitmap, 0, 0, w, h);
  }, [bitmap, version, placed.w, placed.h]);

  const style = {
    left: `${(placed.x / setup.paper.w) * 100}%`,
    top: `${(placed.y / setup.paper.h) * 100}%`,
    width: `${(placed.w / setup.paper.w) * 100}%`,
    height: `${(placed.h / setup.paper.h) * 100}%`,
  };

  return (
    <div
      className={`placed${selected ? ' selected' : ''}${setup.cropLines ? ' cut' : ''}`}
      style={style}
      title={`${item.name}　${placed.w.toFixed(1)} × ${placed.h.toFixed(1)} mm`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(item.id);
      }}
    >
      <canvas ref={ref} />
      {placed.overflow && <span className="overflow-flag" title="超出格位，已等比压缩">压缩</span>}
    </div>
  );
}
