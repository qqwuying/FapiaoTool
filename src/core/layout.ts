import {
  MIN_CELL_MM,
  type InvoiceItem,
  type LayoutPage,
  type LayoutResult,
  type PageSetup,
  type PlacedInvoice,
} from './types';

export interface GridMetrics {
  cols: number;
  rows: number;
  gapX: number;
  gapY: number;
  cellW: number;
  cellH: number;
}

/** 由纸张、边距、行列数与间距算出格位尺寸。参数越界时收敛到可用值。 */
export function measureGrid(setup: PageSetup): GridMetrics {
  const cols = Math.max(1, Math.round(setup.grid.cols));
  const rows = Math.max(1, Math.round(setup.grid.rows));
  const gapX = Math.max(0, setup.gap.x);
  const gapY = Math.max(0, setup.gap.y);
  const m = setup.margin;
  const cellW = (setup.paper.w - m.l - m.r - (cols - 1) * gapX) / cols;
  const cellH = (setup.paper.h - m.t - m.b - (rows - 1) * gapY) / rows;
  return { cols, rows, gapX, gapY, cellW, cellH };
}

/**
 * 参数非法时收敛而不是报错：边距过大导致格宽不足时，自动减少每页张数取能放下的最大档。
 * 返回值同时给出实际生效的参数与提示信息。
 */
export function normalizeSetup(input: PageSetup): { setup: PageSetup; warnings: string[] } {
  const warnings: string[] = [];
  const setup: PageSetup = {
    ...input,
    margin: { ...input.margin },
    gap: { ...input.gap },
    grid: { ...input.grid },
  };

  const maxMarginX = setup.paper.w - MIN_CELL_MM - 10;
  const maxMarginY = setup.paper.h - MIN_CELL_MM - 10;
  if (setup.margin.l + setup.margin.r > maxMarginX) {
    const k = maxMarginX / (setup.margin.l + setup.margin.r || 1);
    setup.margin.l = round1(setup.margin.l * k);
    setup.margin.r = round1(setup.margin.r * k);
    warnings.push('左右边距超出纸宽，已按比例收窄');
  }
  if (setup.margin.t + setup.margin.b > maxMarginY) {
    const k = maxMarginY / (setup.margin.t + setup.margin.b || 1);
    setup.margin.t = round1(setup.margin.t * k);
    setup.margin.b = round1(setup.margin.b * k);
    warnings.push('上下边距超出纸高，已按比例收窄');
  }

  // 格宽/格高不足时降档：逐级减列、减行
  let guard = 0;
  while (measureGrid(setup).cellW < MIN_CELL_MM && setup.grid.cols > 1 && guard++ < 12) {
    setup.grid.cols -= 1;
    warnings.push(`格宽不足 ${MIN_CELL_MM} mm，每页列数自动降为 ${setup.grid.cols}`);
  }
  guard = 0;
  while (measureGrid(setup).cellH < MIN_CELL_MM && setup.grid.rows > 1 && guard++ < 12) {
    setup.grid.rows -= 1;
    warnings.push(`格高不足 ${MIN_CELL_MM} mm，每页行数自动降为 ${setup.grid.rows}`);
  }
  return { setup, warnings };
}

/** 单张发票在纸上的最终尺寸与是否被压缩 */
export function resolveSize(
  item: InvoiceItem,
  setup: PageSetup,
  cellW: number,
  cellH: number,
): { w: number; h: number; overflow: boolean } {
  const src = { w: item.crop.w, h: item.crop.h };
  let w = src.w;
  let h = src.h;

  if (setup.scaleMode === 'fill-width') {
    w = cellW;
    h = src.w > 0 ? (src.h * cellW) / src.w : cellH;
  } else if (setup.scaleMode === 'original') {
    w = src.w;
    h = src.h;
  } else {
    const k = (setup.globalScale / 100) * (item.scale || 1);
    w = src.w * k;
    h = src.h * k;
  }

  let overflow = false;
  if (h > cellH && h > 0) {
    const k = cellH / h;
    w *= k;
    h = cellH;
    overflow = true;
  }
  if (w > cellW && w > 0) {
    const k = cellW / w;
    h *= k;
    w = cellW;
    overflow = true;
  }
  return { w: round2(w), h: round2(h), overflow };
}

/**
 * 复刻文档第 6 章的规则：先左后右、先上后下，排满一页续到下一页，
 * 单张在格内左上对齐，超出格位时等比压缩并标记。
 */
export function computeLayout(items: InvoiceItem[], rawSetup: PageSetup): LayoutResult {
  const { setup, warnings } = normalizeSetup(rawSetup);
  const grid = measureGrid(setup);

  if (setup.spacing === 'gap') {
    return computeGapLayout(items, setup, grid, warnings);
  }

  const perPage = Math.max(1, grid.cols * grid.rows);

  const pages: LayoutPage[] = [];
  items.forEach((item, index) => {
    const pageIndex = Math.floor(index / perPage);
    const slot = index % perPage;
    const row = Math.floor(slot / grid.cols);
    const col = slot % grid.cols;
    const size = resolveSize(item, setup, grid.cellW, grid.cellH);

    const placed: PlacedInvoice = {
      itemId: item.id,
      page: pageIndex,
      slot,
      x: round2(setup.margin.l + col * (grid.cellW + grid.gapX)),
      y: round2(setup.margin.t + row * (grid.cellH + grid.gapY)),
      w: size.w,
      h: size.h,
      overflow: size.overflow,
    };

    if (!pages[pageIndex]) pages[pageIndex] = { index: pageIndex, items: [] };
    pages[pageIndex].items.push(placed);
  });

  const pageCount = Math.max(1, pages.length);
  const filled: LayoutPage[] = Array.from({ length: pageCount }, (_, i) => pages[i] ?? { index: i, items: [] });

  const overflowCount = filled.reduce((n, p) => n + p.items.filter((it) => it.overflow).length, 0);
  if (overflowCount > 0) warnings.push(`${overflowCount} 张因超出格位被等比压缩，可减少每页张数`);

  return {
    pages: filled,
    pageCount,
    perPage,
    cellW: round2(grid.cellW),
    cellH: round2(grid.cellH),
    warnings,
    effective: setup,
  };
}

/** 合计金额（元），未识别的票不计入 */
export function sumAmount(items: InvoiceItem[]): number {
  return round2(items.reduce((s, it) => s + (it.meta.amount ?? 0), 0));
}

/**
 * 批量导入后把同票种、同尺寸的发票聚到一起，组内保持导入时的先后顺序。
 * 火车票单独提权，永远排在最前面（其余组按首次出现顺序）。
 */
export function groupInvoices(items: InvoiceItem[]): InvoiceItem[] {
  const buckets = new Map<string, InvoiceItem[]>();
  for (const item of items) {
    const w = Math.round(item.crop.w / 5) * 5;
    const h = Math.round(item.crop.h / 5) * 5;
    const key = `${item.meta.kind}|${w}x${h}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(item);
    else buckets.set(key, [item]);
  }
  // 火车票提到最前，其余组按首次出现顺序（sort 稳定，同组内顺序不变）
  const rank = (key: string) => (key.startsWith('train|') ? 0 : 1);
  return Array.from(buckets.entries())
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .flatMap(([, bucket]) => bucket);
}

/** 页脚文字：预览与导出共用，保证看到的就是打印出来的 */
export function footerText(pageIndex: number, pageCount: number, itemCount: number, total: number): string {
  return `Page ${pageIndex + 1} / ${pageCount}   items ${itemCount}   total CNY ${total.toFixed(2)}`;
}

/** 按比例模式下的票面原始尺寸（不做格位约束） */
function naturalSize(
  item: InvoiceItem,
  setup: PageSetup,
  availW: number,
  rowCount: number,
): { w: number; h: number } {
  const src = { w: item.crop.w, h: item.crop.h };
  if (setup.scaleMode === 'original') return src;
  if (setup.scaleMode === 'fill-width') {
    // 铺满格宽：把一行可用宽度按张数均分，张与张之间仍留格间距
    const gaps = setup.gap.x * Math.max(0, rowCount - 1);
    const w = Math.max(1, (availW - gaps) / Math.max(1, rowCount));
    return { w, h: src.w > 0 ? (src.h * w) / src.w : src.h };
  }
  const k = (setup.globalScale / 100) * (item.scale || 1);
  return { w: src.w * k, h: src.h * k };
}

/**
 * 按格间距排布：发票保持自身尺寸，行内依次排列并严格保留设定的水平间距，
 * 行与行之间保留垂直间距；仅在超出纸面可用区时整行/整页等比收窄。
 */
function computeGapLayout(
  items: InvoiceItem[],
  setup: PageSetup,
  grid: GridMetrics,
  warnings: string[],
): LayoutResult {
  const m = setup.margin;
  const availW = setup.paper.w - m.l - m.r;
  const availH = setup.paper.h - m.t - m.b;
  const perPage = Math.max(1, grid.cols * grid.rows);

  const pages: LayoutPage[] = [];
  let overflowCount = 0;

  for (let start = 0; start < items.length; start += perPage) {
    const slice = items.slice(start, start + perPage);
    const pageIndex = pages.length;

    const rows: InvoiceItem[][] = [];
    for (let i = 0; i < slice.length; i += grid.cols) {
      rows.push(slice.slice(i, i + grid.cols));
    }

    const measured = rows.map((row, rowIndex) =>
      row.map((item) => {
        const size = naturalSize(item, setup, availW, rows[rowIndex].length);
        return { item, w: size.w, h: size.h };
      }),
    );

    // 行内横向超宽：整行等比收窄，格间距保持原值
    let overflow = false;
    for (const row of measured) {
      const gaps = setup.gap.x * Math.max(0, row.length - 1);
      const total = row.reduce((s, e) => s + e.w, 0);
      if (total + gaps > availW && total > 0) {
        const k = Math.max(0.05, (availW - gaps) / total);
        for (const e of row) {
          e.w *= k;
          e.h *= k;
        }
        overflow = true;
      }
    }

    // 纵向超高：整页等比收窄
    const rowHeights = measured.map((row) => Math.max(0, ...row.map((e) => e.h)));
    const vGaps = setup.gap.y * Math.max(0, rows.length - 1);
    const totalH = rowHeights.reduce((s, h) => s + h, 0);
    const ky = totalH + vGaps > availH && totalH > 0 ? Math.max(0.05, (availH - vGaps) / totalH) : 1;
    if (ky < 1) overflow = true;

    const placedList: PlacedInvoice[] = [];
    let y = m.t;
    let slot = 0;
    measured.forEach((row, rowIndex) => {
      let x = m.l;
      for (const e of row) {
        const w = round2(e.w * ky);
        const h = round2(e.h * ky);
        placedList.push({
          itemId: e.item.id,
          page: pageIndex,
          slot: slot++,
          x: round2(x),
          y: round2(y),
          w,
          h,
          overflow,
        });
        x += w + setup.gap.x;
      }
      y += round2(rowHeights[rowIndex] * ky) + setup.gap.y;
    });

    if (overflow) overflowCount += placedList.length;
    pages.push({ index: pageIndex, items: placedList });
  }

  const pageCount = Math.max(1, pages.length);
  const filled: LayoutPage[] = Array.from(
    { length: pageCount },
    (_, i) => pages[i] ?? { index: i, items: [] },
  );
  if (overflowCount > 0) {
    warnings.push(`${overflowCount} 张超出纸面可用区，已等比收窄；可调小缩放或间距`);
  }

  return {
    pages: filled,
    pageCount,
    perPage,
    cellW: round2(grid.cellW),
    cellH: round2(grid.cellH),
    warnings,
    effective: setup,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
