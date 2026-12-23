import { useEffect, useRef, useState } from 'react';
import { KIND_LABEL, type InvoiceItem } from '../core/types';

interface Props {
  items: InvoiceItem[];
  selectedId: string | null;
  bitmaps: Map<string, HTMLCanvasElement>;
  bitmapVersion: number;
  onSelect: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (fromId: string, toId: string) => void;
  onCrop: (id: string) => void;
}

export function InvoiceList({ items, selectedId, bitmaps, bitmapVersion, onSelect, onDelete, onMove, onCrop }: Props) {
  const dragId = useRef<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  return (
    <aside className="pane pane-list">
      <div className="pane-head">
        <span>发票列表</span>
        <span className="muted">{items.length ? `${items.length} 张` : '空'}</span>
      </div>

      {items.length === 0 && (
        <div className="empty-hint">
          把发票 PDF 拖到这里，或点右上角“导入发票”。
          <br />
          支持多选与整个文件夹。
        </div>
      )}

      <div className="list-body">
        {items.map((item, index) => (
          <div
            key={item.id}
            className={`list-item${item.id === selectedId ? ' selected' : ''}${overId === item.id ? ' drop-target' : ''}`}
            draggable
            onDragStart={(e) => {
              dragId.current = item.id;
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', item.id);
            }}
            onDragOver={(e) => {
              if (!dragId.current) return;
              e.preventDefault();
              setOverId(item.id);
            }}
            onDragEnd={() => {
              dragId.current = null;
              setOverId(null);
            }}
            onDrop={(e) => {
              if (e.dataTransfer.files.length > 0) return;
              e.preventDefault();
              e.stopPropagation();
              const from = dragId.current;
              dragId.current = null;
              setOverId(null);
              if (from && from !== item.id) onMove(from, item.id);
            }}
            onClick={() => onSelect(item.id)}
          >
            <span className="serial">{String(index + 1).padStart(2, '0')}</span>
            <Thumb bitmap={bitmaps.get(item.id)} version={bitmapVersion} />
            <div className="item-text">
              <div className="item-name" title={item.name}>
                {item.name}
              </div>
              <div className="item-sub">
                <span className="kind">{KIND_LABEL[item.meta.kind]}</span>
                <span className="amount">
                  {item.meta.amount !== undefined ? `¥${item.meta.amount.toFixed(2)}` : '金额未识别'}
                </span>
              </div>
            </div>
            <button
              className={`icon-btn${item.cropMode === 'manual' ? ' marked' : ''}`}
              title={item.cropMode === 'manual' ? '手动裁剪（已裁剪）' : '框选裁剪'}
              onClick={(e) => {
                e.stopPropagation();
                onCrop(item.id);
              }}
            >
              ⌗
            </button>
            <button
              className="icon-btn"
              title="移除"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(item.id);
              }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </aside>
  );
}

function Thumb({ bitmap, version }: { bitmap?: HTMLCanvasElement; version: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    cv.width = 112;
    cv.height = 80;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, cv.width, cv.height);
    if (!bitmap || bitmap.width === 0) return;
    const scale = Math.min(cv.width / bitmap.width, cv.height / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    ctx.drawImage(bitmap, (cv.width - w) / 2, (cv.height - h) / 2, w, h);
  }, [bitmap, version]);

  return <canvas ref={ref} className="thumb" />;
}
