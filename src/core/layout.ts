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

/** 装箱过程中的临时行：记录已放发票、行内总宽、行高（取行内最高） */
interface PackRow {
  entries: { item: InvoiceItem; w: number; h: number; shrunk: boolean }[];
  width: number;
  height: number;
}

/**
 * 按格间距排布（流式装箱）：发票保持自身尺寸依次排列，
 * 行内剩余宽度放得下就直接继续放——发票被裁剪或缩小后，
 * 腾出的空间会被后续发票利用；行放不下换新行，页放不下开新页。
 * 每页张数由发票实际尺寸决定（常见 1~4 张），不再固定 rows×cols。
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
  const EPS = 0.5; // 浮点比较容差 mm

  const pages: LayoutPage[] = [];
  let rows: PackRow[] = [];
  let shrunkCount = 0;

  /** 把已装箱的行落成一页，清空状态继续装下一页 */
  const flush = () => {
    if (rows.length === 0) return;
    const pageIndex = pages.length;
    const placedList: PlacedInvoice[] = [];
    let slot = 0;
    let y = m.t;
    for (const row of rows) {
      let x = m.l;
      for (const e of row.entries) {
        placedList.push({
          itemId: e.item.id,
          page: pageIndex,
          slot: slot++,
          x: round2(x),
          y: round2(y),
          w: round2(e.w),
          h: round2(e.h),
          overflow: e.shrunk,
        });
        x += e.w + setup.gap.x;
      }
      y += row.height + setup.gap.y;
    }
    pages.push({ index: pageIndex, items: placedList });
    rows = [];
  };

  for (const item of items) {
    let w: number;
    let h: number;
    let shrunk = false;

    if (setup.scaleMode === 'fill-width') {
      // 流式模式下"铺满"语义：占满可用宽，独占一行
      w = availW;
      h = item.crop.w > 0 ? (item.crop.h * availW) / item.crop.w : availH;
    } else {
      const size = naturalSize(item, setup, availW, 1);
      w = size.w;
      h = size.h;
    }

    // 单张比可用区还宽/还高：等比收窄到能放进一个空页
    if (w > availW && w > 0) {
      const k = availW / w;
      w *= k;
      h *= k;
      shrunk = true;
    }
    if (h > availH && h > 0) {
      const k = availH / h;
      w *= k;
      h *= k;
      shrunk = true;
    }
    if (shrunk) shrunkCount++;

    // 1) 追加到当前行：行内剩余宽度够放（严格保留格间距）
    const last = rows[rows.length - 1];
    if (last && last.width + setup.gap.x + w <= availW + EPS) {
      last.entries.push({ item, w, h, shrunk });
      last.width += setup.gap.x + w;
      last.height = Math.max(last.height, h);
      continue;
    }

    // 2) 换新行：整页已有高度 + 新行高不超过可用高
    const usedH = rows.reduce((s, r) => s + r.height, 0) + setup.gap.y * Math.max(0, rows.length - 1);
    if (rows.length === 0 || usedH + setup.gap.y + h <= availH + EPS) {
      rows.push({ entries: [{ item, w, h, shrunk }], width: w, height: h });
      continue;
    }

    // 3) 页面剩余高度不够：结束当前页，本张成为新页第一行
    flush();
    rows.push({ entries: [{ item, w, h, shrunk }], width: w, height: h });
  }
  flush();

  if (shrunkCount > 0) {
    warnings.push(`${shrunkCount} 张超出纸面可用区，已等比收窄；可调小缩放或间距`);
  }

  const avgPerPage = items.length > 0 ? Math.max(1, Math.round(items.length / Math.max(1, pages.length))) : 1;

  return {
    pages: pages.length > 0 ? pages : [{ index: 0, items: [] }],
    pageCount: Math.max(1, pages.length),
    perPage: avgPerPage,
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
