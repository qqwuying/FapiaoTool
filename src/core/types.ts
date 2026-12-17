/** 领域模型：项目、发票项、页面参数、排版结果。全部使用毫米作为长度单位。 */

/** 裁剪框，相对源 PDF 页面左上角，单位毫米 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PaperSize {
  /** 纸宽 mm */
  w: number;
  /** 纸高 mm */
  h: number;
}

export const PAPERS: Record<string, { label: string; size: PaperSize }> = {
  A4: { label: 'A4', size: { w: 210, h: 297 } },
  A4_LANDSCAPE: { label: 'A4 横向', size: { w: 297, h: 210 } },
};

export type ScaleMode = 'scale' | 'fill-width' | 'original';

export const SCALE_MODE_LABEL: Record<ScaleMode, string> = {
  scale: '按比例缩放',
  'fill-width': '铺满格宽',
  original: '原始尺寸',
};

/** 票种，用于统计与显示。识别不出来时归为 other */
export type InvoiceKind = 'hotel' | 'taxi' | 'train' | 'flight' | 'meal' | 'toll' | 'other';

export const KIND_LABEL: Record<InvoiceKind, string> = {
  hotel: '住宿',
  taxi: '打车',
  train: '火车',
  flight: '飞机',
  meal: '餐饮',
  toll: '通行费',
  other: '其他',
};

export interface InvoiceMeta {
  kind: InvoiceKind;
  /** 发票号码 */
  number?: string;
  /** 开票日期 YYYY-MM-DD */
  date?: string;
  /** 价税合计（元） */
  amount?: number;
}

export interface InvoiceItem {
  id: string;
  /** 对应的源文件 id */
  sourceId: string;
  /** 源文件内的页序号，从 0 开始 */
  pageIndex: number;
  /** 显示名，默认取文件名 */
  name: string;
  /** 源页面尺寸 mm */
  pageSize: PaperSize;
  /** 裁剪框 mm，相对源页面左上角 */
  crop: Rect;
  /** 单张缩放系数，1 表示不额外缩放 */
  scale: number;
  meta: InvoiceMeta;
  /** 裁切来源：auto 自动检测，manual 手动调整，default 检测失败回退 */
  cropMode: 'auto' | 'manual' | 'default';
}

export interface PageMargin {
  l: number;
  r: number;
  t: number;
  b: number;
}

export interface PageSetup {
  paper: PaperSize;
  margin: PageMargin;
  gap: { x: number; y: number };
  grid: { cols: number; rows: number };
  /** 排布方式：gap 按发票自身尺寸 + 固定格间距依次排列；even 把可用区平均分成格位 */
  spacing: SpacingMode;
  /** 全局缩放百分比，100 表示原大 */
  globalScale: number;
  scaleMode: ScaleMode;
  /** 是否在每张发票四周画裁剪边框（预览与导出的 PDF 同时生效） */
  cropLines: boolean;
  /** 是否在页脚输出张数与合计 */
  footer: boolean;
}

export type SpacingMode = 'gap' | 'even';

export const SPACING_LABEL: Record<SpacingMode, string> = {
  gap: '按格间距',
  even: '平均分布',
};

export interface PlacedInvoice {
  itemId: string;
  /** 所属页，从 0 开始 */
  page: number;
  /** 页内格位序号，从 0 开始 */
  slot: number;
  /** 相对纸张左上角 mm */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 是否因超出格位被压缩过 */
  overflow: boolean;
}

export interface LayoutPage {
  index: number;
  items: PlacedInvoice[];
}

export interface LayoutResult {
  pages: LayoutPage[];
  pageCount: number;
  perPage: number;
  /** 格宽 mm */
  cellW: number;
  /** 格高 mm */
  cellH: number;
  warnings: string[];
  /** 参数被自动修正后的实际生效值 */
  effective: PageSetup;
}

export const MM_PER_PT = 25.4 / 72;
export const PT_PER_MM = 72 / 25.4;

/** 单张最小可用格宽，低于此值尝试自动降档 */
export const MIN_CELL_MM = 20;
