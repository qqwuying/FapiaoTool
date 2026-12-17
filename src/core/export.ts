import { PDFDocument, StandardFonts, rgb, type PDFEmbeddedPage } from 'pdf-lib';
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
