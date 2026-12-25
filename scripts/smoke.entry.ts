import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { detectContentBox } from '../src/core/crop';
import { buildPdf } from '../src/core/export';
import { computeLayout, footerText, groupInvoices, measureGrid } from '../src/core/layout';
import { compareVersions, plainNotes } from '../src/core/update';
import type { InvoiceItem, PageSetup } from '../src/core/types';

const PT = 72 / 25.4;

const setup: PageSetup = {
  paper: { w: 210, h: 297 },
  margin: { l: 10, t: 10, r: 10, b: 10 },
  gap: { x: 4, y: 4 },
  grid: { cols: 2, rows: 2 },
  spacing: 'even',
  globalScale: 100,
  scaleMode: 'scale',
  footer: true,
};

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export async function run(): Promise<{ checks: Check[]; pdf: Uint8Array }> {
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail = '') => checks.push({ name, ok, detail });

  // ---------- 1. 裁切检测 ----------
  const PX = 600;
  const PY = 800;
  const rgba = new Uint8ClampedArray(PX * PY * 4).fill(255);
  for (let y = 80; y < 300; y++) {
    for (let x = 60; x < 520; x++) {
      const i = (y * PX + x) * 4;
      rgba[i] = 90;
      rgba[i + 1] = 90;
      rgba[i + 2] = 90;
      rgba[i + 3] = 255;
    }
  }
  const det = detectContentBox(rgba, PX, PY, 210, 297);
  const expectX = (60 / PX) * 210 - 2;
  const expectY = (80 / PY) * 297 - 2;
  const expectRight = ((520 + 1) / PX) * 210 + 2;
  const detOk =
    det.status === 'ok' &&
    Math.abs(det.rect.x - expectX) < 0.6 &&
    Math.abs(det.rect.y - expectY) < 0.6 &&
    Math.abs(det.rect.x + det.rect.w - expectRight) < 0.6;
  check(
    '裁切检测：已知暗块位置能反推出边界',
    detOk,
    `rect=(${det.rect.x}, ${det.rect.y}, ${det.rect.w}, ${det.rect.h}) status=${det.status}`,
  );

  const blank = new Uint8ClampedArray(PX * PY * 4).fill(255);
  const blankDet = detectContentBox(blank, PX, PY, 210, 297);
  check('裁切检测：全白页回退整页', blankDet.status === 'failed' && blankDet.rect.w === 210, `status=${blankDet.status}`);

  // ---------- 2. 格位与坐标 ----------
  const grid = measureGrid(setup);
  const cellW = (210 - 10 - 10 - 4) / 2;
  const cellH = (297 - 10 - 10 - 4) / 2;
  check(
    '格位计算：(纸宽 - 左右边距 - 间距) / 列数',
    Math.abs(grid.cellW - cellW) < 0.01 && Math.abs(grid.cellH - cellH) < 0.01,
    `cellW=${grid.cellW.toFixed(2)} cellH=${grid.cellH.toFixed(2)}`,
  );

  // ---------- 3. 排版 ----------
  const sources = new Map<string, Uint8Array>();
  const items: InvoiceItem[] = [];
  const labels = ['HOTEL', 'TAXI', 'TRAIN', 'FLIGHT'];

  for (let i = 0; i < labels.length; i++) {
    const bytes = await makeInvoice(labels[i], 1280 + i * 10);
    const sourceId = `src${i}`;
    sources.set(sourceId, bytes);
    items.push({
      id: `it${i}`,
      sourceId,
      pageIndex: 0,
      name: `${labels[i]}.pdf`,
      pageSize: { w: 210, h: 297 },
      crop: { x: 15, y: 12, w: 180, h: 95 },
      scale: 1,
      meta: { kind: 'other', amount: 100 + i },
      cropMode: 'auto',
    });
  }

  const layout = computeLayout(items, { ...setup, scaleMode: 'fill-width' });
  const p0 = layout.pages[0];
  check('排版：每页 2×2 共 4 张', layout.perPage === 4 && layout.pageCount === 1, `perPage=${layout.perPage} pages=${layout.pageCount}`);
  check(
    '排版：第一张落在左上格（左边距 10 / 上边距 10）',
    p0.items[0].x === 10 && p0.items[0].y === 10,
    `x=${p0.items[0].x} y=${p0.items[0].y}`,
  );
  check(
    '排版：第二张在第一行右侧，间距 4 mm',
    Math.abs(p0.items[1].x - (10 + cellW + 4)) < 0.01,
    `x=${p0.items[1].x} 期望=${(10 + cellW + 4).toFixed(2)}`,
  );
  check(
    '排版：铺满格宽后宽度等于格宽',
    Math.abs(p0.items[0].w - cellW) < 0.01,
    `w=${p0.items[0].w} 期望=${cellW.toFixed(2)}`,
  );

  const tight = computeLayout(items, { ...setup, grid: { cols: 9, rows: 9 }, margin: { l: 10, t: 10, r: 10, b: 10 } });
  check('非法参数：格宽不足时自动降档并给出提示', tight.effective.grid.cols < 9 && tight.warnings.length > 0, `cols=${tight.effective.grid.cols}`);

  // 按格间距排布
  const gapSetup: PageSetup = { ...setup, spacing: 'gap', grid: { cols: 1, rows: 2 }, margin: { l: 2, t: 2, r: 2, b: 2 }, gap: { x: 4, y: 6 } };
  const stacked = computeLayout(items.slice(0, 2), gapSetup);
  const s0 = stacked.pages[0].items[0];
  const s1 = stacked.pages[0].items[1];
  check(
    '间距模式：竖排两行之间严格等于垂直格间距',
    s0.x === 2 && s0.y === 2 && Math.abs(s1.y - (2 + s0.h + 6)) < 0.01,
    `y0=${s0.y} h0=${s0.h} y1=${s1.y} 期望=${(2 + s0.h + 6).toFixed(2)}`,
  );
  check('间距模式：不缩放时保持票面原始尺寸', Math.abs(s0.w - 180) < 0.01 && Math.abs(s0.h - 95) < 0.01, `w=${s0.w} h=${s0.h}`);

  const sideBySide = computeLayout(items.slice(0, 2), { ...gapSetup, grid: { cols: 2, rows: 1 } });
  const b0 = sideBySide.pages[0].items[0];
  const b1 = sideBySide.pages[0].items[1];
  check(
    '间距模式：行内放不下自动换行，保持原始尺寸不硬挤',
    b0.w === 180 && b1.x === 2 && Math.abs(b1.y - (2 + 95 + 6)) < 0.01 && sideBySide.pageCount === 1,
    `w=${b0.w} y1=${b1.y} 期望=${(2 + 95 + 6).toFixed(2)}`,
  );

  // 流式装箱：缩小后的发票腾出的空间能被后续发票利用
  // 90×47 的小票在 70% 缩放下是 63×32.9；A4 可用区 206×287 一行能放 3 张
  const smallItems: InvoiceItem[] = items.slice(0, 4).map((it, i) => ({
    ...it,
    id: `sm${i}`,
    crop: { x: 10, y: 10, w: 90, h: 47 },
  }));
  const packed = computeLayout(smallItems, { ...gapSetup, globalScale: 70 });
  check(
    '流式装箱：4 张缩小发票按剩余空间装进 1 页（3+1）',
    packed.pageCount === 1 && packed.pages[0].items.length === 4,
    `pages=${packed.pageCount} 首页=${packed.pages[0].items.length} 张`,
  );
  const pk = packed.pages[0].items;
  check(
    '流式装箱：第 3 张紧跟第 2 张之后（间距严格 4 mm）',
    Math.abs(pk[1].x - (pk[0].x + pk[0].w + 4)) < 0.01 && Math.abs(pk[2].x - (pk[1].x + pk[1].w + 4)) < 0.01,
    `x=${pk.map((e) => e.x).join(',')}`,
  );
  check(
    '流式装箱：第 4 张换行到第二行（行距严格 6 mm）',
    Math.abs(pk[3].y - (pk[0].y + pk[0].h + 6)) < 0.01 && pk[3].x === 2,
    `y3=${pk[3].y} 期望=${(pk[0].y + pk[0].h + 6).toFixed(2)}`,
  );

  // 裁剪腾出空间：一张大票手动裁小后，同页能塞进更多张
  const before = computeLayout(items.slice(0, 1), { ...gapSetup, globalScale: 70 });
  const cropped = computeLayout(
    items.slice(0, 1).map((it) => ({ ...it, id: 'c0', crop: { x: 0, y: 0, w: 90, h: 47 } })),
    { ...gapSetup, globalScale: 70 },
  );
  check(
    '流式装箱：裁剪后单张占位变小',
    cropped.pages[0].items[0].w < before.pages[0].items[0].w,
    `裁前=${before.pages[0].items[0].w} 裁后=${cropped.pages[0].items[0].w}`,
  );

  // 归组：火车票连续且排在最前
  const mixed: InvoiceItem[] = [
    { ...items[0], id: 'g1', meta: { kind: 'other', amount: 1 } },
    { ...items[1], id: 'g2', meta: { kind: 'train', amount: 2 } },
    { ...items[2], id: 'g3', meta: { kind: 'other', amount: 3 } },
    { ...items[3], id: 'g4', meta: { kind: 'train', amount: 4 } },
  ];
  const grouped = groupInvoices(mixed).map((it) => it.meta.kind);
  check(
    '归组：火车票连续且排在最前',
    grouped.join(',') === 'train,train,other,other',
    grouped.join(','),
  );
  check('页脚文案：预览与导出共用', footerText(0, 2, 3, 99.5).includes('Page 1 / 2'));

  // ---------- 4. 导出 ----------
  const pdf = await buildPdf({
    sources,
    items,
    layout,
    setup: layout.effective,
    footer: true,
    total: 100 + 101 + 102 + 103,
  });
  const head = new TextDecoder().decode(pdf.slice(0, 5));
  check('导出：产出合法 PDF', head === '%PDF-', `head=${head} size=${pdf.length}`);

  // ---------- 检查更新 ----------
  check('版本比较：0.2.10 大于 0.2.9', compareVersions('0.2.10', '0.2.9') === 1);
  check('版本比较：v 前缀与相同版本判等', compareVersions('v0.2.8', '0.2.8') === 0);
  check('版本比较：旧版本返回 -1', compareVersions('0.2.7', '0.2.8') === -1);

  const notes = plainNotes(
    '## 修复\n\n- **导出**：`embedPage` 丢章\n\n| 平台 | 文件 |\n| --- | --- |\n| macOS | a.dmg |\n',
  );
  check(
    '变更内容清洗：去掉标记并保留条目',
    notes.includes('修复') && notes.includes('• 导出：embedPage 丢章') && notes.includes('macOS   a.dmg'),
    JSON.stringify(notes),
  );

  return { checks, pdf };
}

/** 造一张假的 A4 发票：左上角一块有边框的票面，其余留白 */
async function makeInvoice(title: string, amount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([210 * PT, 297 * PT]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const x0 = 15 * PT;
  const y1 = 297 * PT - 12 * PT;
  const w = 180 * PT;
  const h = 95 * PT;
  const y0 = y1 - h;

  page.drawRectangle({ x: x0, y: y0, width: w, height: h, borderColor: rgb(0.63, 0.1, 0.1), borderWidth: 1.2 });
  page.drawText('E-INVOICE', { x: x0 + 12, y: y1 - 26, size: 16, font: bold, color: rgb(0.24, 0.16, 0.12) });
  page.drawText(`TYPE ${title}`, { x: x0 + 200, y: y1 - 24, size: 10, font, color: rgb(0.4, 0.4, 0.4) });

  for (let i = 0; i < 5; i++) {
    const y = y1 - 46 - i * 9;
    page.drawText(`ITEM ${i + 1}   description line   ${(amount / 5).toFixed(2)}`, {
      x: x0 + 12,
      y,
      size: 8.5,
      font,
      color: rgb(0.25, 0.25, 0.28),
    });
  }

  page.drawText(`TOTAL  CNY ${amount.toFixed(2)}`, {
    x: x0 + w - 150,
    y: y0 + 14,
    size: 11,
    font: bold,
    color: rgb(0.1, 0.1, 0.1),
  });
  page.drawText('NO. 24410000000012345678', { x: x0 + 12, y: y0 + 12, size: 8, font, color: rgb(0.45, 0.45, 0.45) });

  return await doc.save();
}
