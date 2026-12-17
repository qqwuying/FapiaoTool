import { useEffect, useRef, useState } from 'react';
import { openSource, type PdfDoc } from '../render/pdf';

interface Props {
  /** 已排版好的 A4 PDF 字节 */
  bytes: Uint8Array;
  defaultName: string;
  onClose: () => void;
}

/** 预览用栅格精度，屏幕显示足够且省内存 */
const PREVIEW_SCALE = 1.4;
/** 打印用栅格精度：A4 约 288dpi，与导出 PDF 里的矢量版式一一对应 */
const PRINT_SCALE = 4;

/**
 * 打印预览：把排版结果逐页渲染出来给用户确认，点"打印"后再交给系统打印对话框。
 * 打印通道是"页面图 + A4 HTML"，因为 Chromium 的 PDF 插件在 webContents.print() 下打不出内容。
 */
export function PrintPreviewDialog({ bytes, defaultName, onClose }: Props) {
  const [pages, setPages] = useState<HTMLCanvasElement[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const docRef = useRef<PdfDoc | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { doc } = await openSource(bytes);
        if (cancelled) {
          doc.destroy().catch(() => undefined);
          return;
        }
        docRef.current = doc;
        setTotal(doc.numPages);
        for (let i = 1; i <= doc.numPages; i++) {
          const canvas = await renderPage(doc, i, PREVIEW_SCALE);
          if (cancelled) return;
          setPages((prev) => [...prev, canvas]);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
      const doc = docRef.current;
      docRef.current = null;
      doc?.destroy().catch(() => undefined);
    };
  }, [bytes]);

  const doPrint = async () => {
    const bridge = window.fapiao;
    const doc = docRef.current;
    if (!bridge || !doc) return;
    setPreparing(true);
    setError(null);
    try {
      const pngs: Uint8Array[] = [];
      for (let i = 1; i <= doc.numPages; i++) {
        const canvas = await renderPage(doc, i, PRINT_SCALE);
        const blob = await canvasToBlob(canvas);
        pngs.push(new Uint8Array(await blob.arrayBuffer()));
        // 及时释放大画布，避免多页时内存堆积
        canvas.width = 1;
        canvas.height = 1;
      }
      const res = await bridge.printPages({ pages: pngs, defaultName });
      if (!res.ok) {
        setError(res.message || '启动打印失败');
        return;
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={preparing ? undefined : onClose}>
      <div className="modal modal-print" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>打印预览</b>
          <span className="print-sub">{total > 0 ? `共 ${total} 页 · A4` : '正在排版…'}</span>
          <button className="modal-close" onClick={onClose} title="关闭" disabled={preparing}>
            ×
          </button>
        </div>

        <div className="print-pages">
          {pages.map((canvas, i) => (
            <div className="print-page" key={i}>
              <CanvasHost canvas={canvas} />
              <span className="print-page-no">
                {i + 1} / {total}
              </span>
            </div>
          ))}
          {loading && <div className="print-loading">正在生成预览…</div>}
        </div>

        {error && <div className="print-error">{error}</div>}

        <div className="modal-foot print-foot">
          <span className="hint-line">打印时请保持 100% 实际大小，不要勾选缩放</span>
          <div className="print-actions">
            <button className="btn ghost" onClick={onClose} disabled={preparing}>
              取消
            </button>
            <button
              className="btn"
              onClick={doPrint}
              disabled={preparing || loading || pages.length === 0}
            >
              {preparing ? '正在准备打印…' : '打印'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 把 pdf.js 渲染出的 canvas 挂到 DOM，卸载时移除 */
function CanvasHost({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.appendChild(canvas);
    return () => {
      canvas.remove();
    };
  }, [canvas]);

  return <div className="print-page-canvas" ref={ref} />;
}

/** 渲染 PDF 的某一页到独立 canvas */
async function renderPage(doc: PdfDoc, pageNo: number, scale: number): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageNo);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布上下文');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  page.cleanup();
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('页面转图失败'));
    }, 'image/png');
  });
}
