import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRef,
  PDFStream,
  StandardFonts,
  rgb,
  type PDFEmbeddedPage,
  type PDFPage,
} from 'pdf-lib';
import { footerText } from './layout';
import { PT_PER_MM, type InvoiceItem, type LayoutResult, type PageSetup } from './types';

export interface ExportOptions {
  /** 源文件字节，key 为 sourceId */
  sources: Map<string, Uint8Array>;
  items: InvoiceItem[];
  layout: LayoutResult;
  setup: PageSetup;
  /** 页脚标注页码与张数、合计 */
  footer: boolean;
  total: number;
}

/** 需要绘制到页面的可见注释类型；电子发票专用章是 Stamp */
const VISIBLE_ANNOTS = new Set(['Stamp', 'Square', 'Circle', 'Ink', 'Line', 'Polygon', 'PolyLine', 'Widget', 'FreeText']);

/**
 * 把页面上的可见注释烧进内容流。
 *
 * pdf-lib 的 embedPage 只复制页面内容流与资源，不复制 Annots；而电子发票的专用章
 * 恰恰是 Stamp 注释（外观流存在 AP/N 里）。直接嵌入会导致导出与打印时章消失。
 * 这里把注释外观当作 Form XObject 按 Rect 绘制到页面内容流，随后清空 Annots。
 */
function flattenAnnotations(doc: PDFDocument, page: PDFPage): void {
  const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (!annots || annots.size() === 0) return;
  const ctx = doc.context;

  const num = (o: unknown): number => {
    const v = o instanceof PDFRef ? ctx.lookup(o) : o;
    return v instanceof PDFNumber ? v.asNumber() : 0;
  };

  let ops = '';
  let count = 0;

  for (let i = 0; i < annots.size(); i++) {
    const annot = ctx.lookup(annots.get(i));
    if (!(annot instanceof PDFDict)) continue;
    const subtype = annot.get(PDFName.of('Subtype'));
    if (!subtype) continue;
    if (!VISIBLE_ANNOTS.has(subtype.toString().replace('/', ''))) continue;

    // 跳过 Hidden（2）与 NoView（32）标记的注释
    const flags = annot.lookupMaybe(PDFName.of('F'), PDFNumber);
    const f = flags ? flags.asNumber() : 0;
    if ((f & 2) !== 0 || (f & 32) !== 0) continue;

    const ap = annot.lookupMaybe(PDFName.of('AP'), PDFDict);
    if (!ap) continue;
    let nRef = ap.get(PDFName.of('N'));
    if (!nRef) continue;

    // AP/N 可能是状态字典（/On -> 外观流），按 AS 取对应外观
    let nObj = ctx.lookup(nRef);
    if (nObj instanceof PDFDict && !nObj.get(PDFName.of('Subtype'))) {
      const as = annot.get(PDFName.of('AS'));
      const picked = as instanceof PDFName ? nObj.get(as) : undefined;
      if (!picked) continue;
      nRef = picked;
      nObj = ctx.lookup(nRef);
    }

    // 外观流是 PDFStream，字典挂在 .dict 上（PDFRawStream 并不继承 PDFDict）
    const formDict = nObj instanceof PDFStream ? nObj.dict : nObj instanceof PDFDict ? nObj : undefined;
    if (!formDict) continue;
    if (formDict.get(PDFName.of('Subtype'))?.toString() !== '/Form') continue;

    const rect = annot.lookupMaybe(PDFName.of('Rect'), PDFArray);
    if (!rect || rect.size() < 4) continue;
    const r = [0, 1, 2, 3].map((k) => num(rect.get(k)));
    const rx0 = Math.min(r[0], r[2]);
    const ry0 = Math.min(r[1], r[3]);
    const rw = Math.abs(r[2] - r[0]);
    const rh = Math.abs(r[3] - r[1]);
    if (rw <= 0 || rh <= 0) continue;

    // 把外观流的 BBox 映射到注释 Rect（Form 自身的 Matrix 由查看器在 Do 时应用）
    const bbox = formDict.lookupMaybe(PDFName.of('BBox'), PDFArray);
    let bx0 = 0;
    let by0 = 0;
    let bw = rw;
    let bh = rh;
    if (bbox && bbox.size() === 4) {
      const b = [0, 1, 2, 3].map((k) => num(bbox.get(k)));
      bx0 = Math.min(b[0], b[2]);
      by0 = Math.min(b[1], b[3]);
      bw = b[2] - b[0];
      bh = b[3] - b[1];
    }
    const sx = bw ? rw / bw : 1;
    const sy = bh ? rh / bh : 1;
    const tx = rx0 - bx0 * sx;
    const ty = ry0 - by0 * sy;

    const ref = nRef instanceof PDFRef ? nRef : ctx.register(nObj as PDFDict);
    const name = page.node.newXObject(`Flatten${count++}`, ref);
    ops += `q ${fixed(sx)} 0 0 ${fixed(sy)} ${fixed(tx)} ${fixed(ty)} cm ${name.toString()} Do Q\n`;
  }

  if (!ops) return;

  const streamRef = ctx.register(ctx.flateStream(ops));
  const raw = page.node.get(PDFName.of('Contents'));
  const resolved = raw instanceof PDFRef ? ctx.lookup(raw) : raw;
  if (resolved instanceof PDFArray) {
    resolved.push(streamRef);
  } else if (raw) {
    page.node.set(PDFName.of('Contents'), ctx.obj([raw, streamRef]));
  } else {
    page.node.set(PDFName.of('Contents'), ctx.obj([streamRef]));
  }

  // 已烧进内容流，移除注释避免查看器重复叠加
  page.node.delete(PDFName.of('Annots'));
}

function fixed(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * 按排版结果生成 A4 PDF。
 * 发票以矢量方式嵌入（embedPage + 自定义 boundingBox 实现裁切），全程不做位图转换，
 * 输出的文字可选中，打印不受分辨率限制。
 */
export async function buildPdf(opts: ExportOptions): Promise<Uint8Array> {
  const { sources, items, layout, setup, footer, total } = opts;

  const out = await PDFDocument.create();
  const itemMap = new Map(items.map((it) => [it.id, it]));

  const docCache = new Map<string, PDFDocument>();
  const embedCache = new Map<string, PDFEmbeddedPage>();

  const pageW = setup.paper.w * PT_PER_MM;
  const pageH = setup.paper.h * PT_PER_MM;

  const font = footer ? await out.embedFont(StandardFonts.Helvetica) : null;

  for (const layoutPage of layout.pages) {
    const page = out.addPage([pageW, pageH]);

    for (const placed of layoutPage.items) {
      const item = itemMap.get(placed.itemId);
      if (!item) continue;

      const key = `${item.sourceId}#${item.pageIndex}`;
      let embedded = embedCache.get(key);
      if (!embedded) {
        let srcDoc = docCache.get(item.sourceId);
        if (!srcDoc) {
          const bytes = sources.get(item.sourceId);
          if (!bytes) continue;
          srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
          docCache.set(item.sourceId, srcDoc);
        }
        const srcPage = srcDoc.getPage(item.pageIndex);
        // 先把专用章等注释烧进内容流，否则 embedPage 会把章丢掉
        flattenAnnotations(srcDoc, srcPage);
        const srcH = srcPage.getHeight();
        const crop = item.crop;
        // pdf-lib 的 boundingBox 用 PDF 坐标（左下原点）的 left/bottom/right/top，
        // 需要把以左上原点记录的毫米裁切框换算过去
        const left = crop.x * PT_PER_MM;
        const bottom = srcH - (crop.y + crop.h) * PT_PER_MM;
        embedded = await out.embedPage(srcPage, {
          left,
          bottom,
          right: left + crop.w * PT_PER_MM,
          top: bottom + crop.h * PT_PER_MM,
        });
        embedCache.set(key, embedded);
      }

      page.drawPage(embedded, {
        x: placed.x * PT_PER_MM,
        y: (setup.paper.h - placed.y - placed.h) * PT_PER_MM,
        width: placed.w * PT_PER_MM,
        height: placed.h * PT_PER_MM,
      });

      // 裁剪边框：沿票面四周画细线，打印后顺着线剪
      if (setup.cropLines) {
        page.drawRectangle({
          x: placed.x * PT_PER_MM,
          y: (setup.paper.h - placed.y - placed.h) * PT_PER_MM,
          width: placed.w * PT_PER_MM,
          height: placed.h * PT_PER_MM,
          borderColor: rgb(0.62, 0.66, 0.7),
          borderWidth: 0.4,
        });
      }
    }

    if (footer && font) {
      const label = footerText(layoutPage.index, layout.pageCount, layoutPage.items.length, total);
      page.drawText(label, {
        x: 12 * PT_PER_MM,
        y: 8 * PT_PER_MM,
        size: 7,
        font,
        color: rgb(0.55, 0.6, 0.66),
      });
    }
  }

  out.setTitle('发票排版打印输出');
  out.setSubject(`FapiaoTool 导出，共 ${layout.pageCount} 页 ${items.length} 张`);
  out.setCreator('FapiaoTool');

  return await out.save();
}
