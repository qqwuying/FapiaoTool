import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detectContentBox } from '../core/crop';
import { MM_PER_PT, type InvoiceKind, type InvoiceMeta, type PaperSize, type Rect } from '../core/types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = pdfjs.PDFDocumentProxy;

/** 检测裁切框时使用的栅格化精度 */
const DETECT_DPI = 100;
/** 预览位图精度 */
export const BITMAP_DPI = 150;

export interface OpenedSource {
  doc: PdfDoc;
  pages: { index: number; size: PaperSize }[];
}

/** pdf.js 运行期资源（CMap、基础字体）的位置，dev 与打包环境都相对 index.html 解析 */
function assetUrl(dir: string): string {
  return new URL(`./${dir}/`, document.baseURI).href;
}

/**
 * 统一的渲染参数。
 * 电子发票的专用章是页面注释（Annots 里的 Stamp），不属于页面内容流。
 * pdf.js 的 render 默认 annotationMode 就是 ENABLE，注释会直接绘进主画布；
 * 这里显式声明以免默认值变动。注意不要传 annotationCanvasMap：
 * 一旦提供该 Map，带独立画布的注释会被画到副画布上且不会合成回主画布，
 * 结果就是主界面预览里看不到章。
 */
function renderParams(canvasContext: CanvasRenderingContext2D, viewport: pdfjs.PageViewport) {
  return {
    canvasContext,
    viewport,
    annotationMode: pdfjs.AnnotationMode.ENABLE,
  };
}

export async function openSource(bytes: Uint8Array): Promise<OpenedSource> {
  const doc = await pdfjs.getDocument({
    // pdf.js 会把 data 的 ArrayBuffer 转移给 worker，调用方的视图随之失效（byteLength 归零）。
    // 这里必须传副本，否则后面导出 PDF 时拿到的源字节是空的。
    data: bytes.slice(),
    isEvalSupported: false,
    // 国内发票常使用 GBK-EUC-H、UniGB-UCS2-H 等预定义 CMap 与未内嵌的中文字体。
    // 不提供下面两项时，票面中文既抽不出正确文本，也画不出字形（表现为一片空白）。
    cMapUrl: assetUrl('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: assetUrl('standard_fonts'),
  }).promise;
  const pages: { index: number; size: PaperSize }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    pages.push({
      index: i - 1,
      size: { w: round2(vp.width * MM_PER_PT), h: round2(vp.height * MM_PER_PT) },
    });
  }
  return { doc, pages };
}

/** 自动检测某一页的票面边界 */
export async function detectCrop(doc: PdfDoc, pageIndex: number, size: PaperSize): Promise<{ rect: Rect; status: 'ok' | 'full' | 'failed' }> {
  const page = await doc.getPage(pageIndex + 1);
  const vp = page.getViewport({ scale: DETECT_DPI / 72 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { rect: { x: 0, y: 0, w: size.w, h: size.h }, status: 'failed' };

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render(renderParams(ctx, vp)).promise;

  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const result = detectContentBox(data, canvas.width, canvas.height, size.w, size.h);

  // 释放位图，避免批量导入时内存堆积
  canvas.width = 1;
  canvas.height = 1;

  return result;
}

/** 把某一页的指定区域渲染成位图，供预览与列表缩略图使用 */
export async function renderCroppedBitmap(
  doc: PdfDoc,
  pageIndex: number,
  crop: Rect,
  size: PaperSize,
  dpi = BITMAP_DPI,
): Promise<HTMLCanvasElement> {
  const page = await doc.getPage(pageIndex + 1);
  const scale = dpi / 72;
  const vp = page.getViewport({ scale });
  const full = document.createElement('canvas');
  full.width = Math.max(1, Math.round(vp.width));
  full.height = Math.max(1, Math.round(vp.height));
  const fctx = full.getContext('2d');
  if (!fctx) throw new Error('无法创建画布上下文');

  fctx.fillStyle = '#ffffff';
  fctx.fillRect(0, 0, full.width, full.height);
  await page.render(renderParams(fctx, vp)).promise;

  const pxPerMmX = full.width / size.w;
  const pxPerMmY = full.height / size.h;
  const sx = crop.x * pxPerMmX;
  const sy = crop.y * pxPerMmY;
  const sw = Math.max(1, crop.w * pxPerMmX);
  const sh = Math.max(1, crop.h * pxPerMmY);

  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(sw));
  out.height = Math.max(1, Math.round(sh));
  const octx = out.getContext('2d');
  if (!octx) throw new Error('无法创建画布上下文');
  octx.fillStyle = '#ffffff';
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(full, sx, sy, sw, sh, 0, 0, out.width, out.height);

  full.width = 1;
  full.height = 1;
  return out;
}

/** 从 PDF 文本层抽取票面信息；抽不到就留空，不阻塞导入 */
export async function extractMeta(doc: PdfDoc, pageIndex: number): Promise<InvoiceMeta> {
  const meta: InvoiceMeta = { kind: 'other' };
  try {
    const page = await doc.getPage(pageIndex + 1);
    const content = await page.getTextContent();
    const text = content.items
      .map((it) => ('str' in it && typeof it.str === 'string' ? it.str : ''))
      .join(' ');
    const flat = text.replace(/\s+/g, '');

    const number =
      flat.match(/发票号码[:：]?(\d{8,20})/)?.[1] ??
      flat.match(/发票号[:：]?(\d{8,20})/)?.[1] ??
      flat.match(/\b(\d{20})\b/)?.[1];
    if (number) meta.number = number;

    const date = flat.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日/);
    if (date) {
      meta.date = `${date[1]}-${pad(date[2])}-${pad(date[3])}`;
    }

    const amount =
      flat.match(/[（(]小写[)）][¥￥]?([\d,]+\.\d{2})/)?.[1] ??
      flat.match(/价税合计[^0-9¥￥]{0,12}[¥￥]?([\d,]+\.\d{2})/)?.[1] ??
      flat.match(/[¥￥]([\d,]+\.\d{2})/)?.[1];
    if (amount) meta.amount = Number(amount.replace(/,/g, ''));

    meta.kind = guessKind(flat, meta.number !== undefined);
    page.cleanup();
  } catch {
    // 文本层不可用时保持空值
  }
  return meta;
}

function guessKind(text: string, _hasNumber: boolean): InvoiceKind {
  if (/(住宿|客房|酒店|宾馆)/.test(text)) return 'hotel';
  if (/(铁路|火车|车票|铁路电子客票)/.test(text)) return 'train';
  if (/(航空|机票|行程单|客票)/.test(text)) return 'flight';
  if (/(餐饮|餐厅|食品|外卖)/.test(text)) return 'meal';
  if (/(通行费|过路|收费公路)/.test(text)) return 'toll';
  if (/(运输服务|出租|网约车|客运|滴滴|出行)/.test(text)) return 'taxi';
  return 'other';
}

function pad(s: string): string {
  return s.length < 2 ? `0${s}` : s;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
