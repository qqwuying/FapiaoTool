import {
  SCALE_MODE_LABEL,
  SPACING_LABEL,
  type InvoiceItem,
  type PageSetup,
  type ScaleMode,
  type SpacingMode,
} from '../core/types';

interface Props {
  setup: PageSetup;
  onSetup: (next: PageSetup) => void;
  item: InvoiceItem | null;
  onUpdateItem: (patch: Partial<InvoiceItem>) => void;
  onCropChange: (patch: Partial<InvoiceItem['crop']>) => void;
  onResetCrop: () => void;
  onVisualCrop: () => void;
  warnings: string[];
}

const PRESETS = [
  { count: 1, cols: 1, rows: 1 },
  { count: 2, cols: 1, rows: 2 },
  { count: 4, cols: 2, rows: 2 },
  { count: 6, cols: 2, rows: 3 },
  { count: 9, cols: 3, rows: 3 },
];

export function ParamsPanel({ setup, onSetup, item, onUpdateItem, onCropChange, onResetCrop, onVisualCrop, warnings }: Props) {
  const patch = (p: Partial<PageSetup>) => onSetup({ ...setup, ...p });
  const activePreset = PRESETS.find((p) => p.cols === setup.grid.cols && p.rows === setup.grid.rows);

  return (
    <aside className="pane pane-params">
      <div className="pane-head">
        <span>排版参数</span>
      </div>

      <div className="params-body">
        {warnings.length > 0 && (
          <div className="warn-box">
            {warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        )}

        <section className="group">
          <h4>纸张与排列</h4>
          <div className="seg">
            {PRESETS.map((p) => (
              <button
                key={p.count}
                className={activePreset?.count === p.count ? 'on' : ''}
                disabled={setup.spacing === 'gap'}
                onClick={() => patch({ grid: { cols: p.cols, rows: p.rows } })}
              >
                {p.count}
              </button>
            ))}
          </div>
          <div className="seg seg-wide">
            <button
              className={setup.paper.w === 210 ? 'on' : ''}
              onClick={() => patch({ paper: { w: 210, h: 297 } })}
            >
              A4 纵向
            </button>
            <button
              className={setup.paper.w === 297 ? 'on' : ''}
              onClick={() => patch({ paper: { w: 297, h: 210 } })}
            >
              A4 横向
            </button>
          </div>
          <div className="hint-line">
            {setup.spacing === 'gap'
              ? '按格间距模式自动装箱：每页放几张由发票实际尺寸决定，裁剪或缩小后剩余空间会继续放下一张'
              : `当前 ${setup.grid.cols} 列 × ${setup.grid.rows} 行，每页 ${setup.grid.cols * setup.grid.rows} 张`}
          </div>
        </section>

        <section className="group">
          <h4>边距</h4>
          <div className="grid2">
            <Num label="左" value={setup.margin.l} onChange={(v) => patch({ margin: { ...setup.margin, l: v } })} />
            <Num label="上" value={setup.margin.t} onChange={(v) => patch({ margin: { ...setup.margin, t: v } })} />
            <Num label="右" value={setup.margin.r} onChange={(v) => patch({ margin: { ...setup.margin, r: v } })} />
            <Num label="下" value={setup.margin.b} onChange={(v) => patch({ margin: { ...setup.margin, b: v } })} />
          </div>
          <h4 className="mt">格间距</h4>
          <div className="grid2">
            <Num label="水平" value={setup.gap.x} onChange={(v) => patch({ gap: { ...setup.gap, x: v } })} max={20} />
            <Num label="垂直" value={setup.gap.y} onChange={(v) => patch({ gap: { ...setup.gap, y: v } })} max={20} />
          </div>
          <h4 className="mt">间距方式</h4>
          <div className="seg seg-wide">
            {(Object.keys(SPACING_LABEL) as SpacingMode[]).map((mode) => (
              <button
                key={mode}
                className={setup.spacing === mode ? 'on' : ''}
                onClick={() => patch({ spacing: mode })}
              >
                {SPACING_LABEL[mode]}
              </button>
            ))}
          </div>
          <div className="hint-line">
            {setup.spacing === 'gap'
              ? '发票按自身尺寸依次排列，间距严格等于上面的格间距'
              : '把可用区平均分成格位，发票在格内左上对齐'}
          </div>
        </section>

        <section className="group">
          <h4>缩放</h4>
          <select
            className="select"
            value={setup.scaleMode}
            onChange={(e) => patch({ scaleMode: e.target.value as ScaleMode })}
          >
            {(Object.keys(SCALE_MODE_LABEL) as ScaleMode[]).map((m) => (
              <option key={m} value={m}>
                {SCALE_MODE_LABEL[m]}
              </option>
            ))}
          </select>
          <div className={`slider-row${setup.scaleMode !== 'scale' ? ' disabled' : ''}`}>
            <span>全局</span>
            <input
              type="range"
              min={50}
              max={150}
              step={1}
              value={setup.globalScale}
              disabled={setup.scaleMode !== 'scale'}
              onChange={(e) => patch({ globalScale: Number(e.target.value) })}
            />
            <Num
              label=""
              value={Math.round(setup.globalScale)}
              onChange={(v) => patch({ globalScale: v })}
              min={50}
              max={150}
              step={1}
              suffix="%"
              disabled={setup.scaleMode !== 'scale'}
            />
          </div>
          <div className="scale-presets">
            {[50, 60, 70, 80, 90, 100].map((preset) => (
              <button
                key={preset}
                className={Math.round(setup.globalScale) === preset ? 'on' : ''}
                disabled={setup.scaleMode !== 'scale'}
                onClick={() => patch({ globalScale: preset })}
              >
                <span>{preset}%</span>
                {preset === 70 && <i className="tag">推荐</i>}
              </button>
            ))}
          </div>
        </section>

        <section className="group">
          <h4>输出</h4>
          <label className="check">
            <input
              type="checkbox"
              checked={setup.cropLines}
              onChange={(e) => patch({ cropLines: e.target.checked })}
            />
            <span>每张发票加裁剪边框（打印与导出同时生效）</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={setup.footer}
              onChange={(e) => patch({ footer: e.target.checked })}
            />
            <span>在页脚标注页码、张数与合计</span>
          </label>
        </section>

        {item ? (
          <section className="group group-sel">
            <h4>选中发票</h4>
            <div className="sel-name" title={item.name}>
              {item.name}
            </div>
            <div className="hint-line">
              源页面 {item.pageSize.w.toFixed(0)} × {item.pageSize.h.toFixed(0)} mm ·{' '}
              {item.cropMode === 'auto' ? '自动裁切' : item.cropMode === 'manual' ? '手动裁切' : '未裁切'}
            </div>
            <div className="slider-row">
              <span>单张</span>
              <input
                type="range"
                min={50}
                max={150}
                step={1}
                value={Math.round(item.scale * 100)}
                onChange={(e) => onUpdateItem({ scale: Number(e.target.value) / 100 })}
              />
              <Num
                label=""
                value={Math.round(item.scale * 100)}
                onChange={(v) => onUpdateItem({ scale: v / 100 })}
                min={50}
                max={150}
                step={1}
                suffix="%"
              />
            </div>
            <h4 className="mt">裁切框</h4>
            <div className="grid2">
              <Num label="X" value={item.crop.x} onChange={(v) => onCropChange({ x: v })} max={item.pageSize.w} />
              <Num label="Y" value={item.crop.y} onChange={(v) => onCropChange({ y: v })} max={item.pageSize.h} />
              <Num label="宽" value={item.crop.w} onChange={(v) => onCropChange({ w: v })} max={item.pageSize.w} />
              <Num label="高" value={item.crop.h} onChange={(v) => onCropChange({ h: v })} max={item.pageSize.h} />
            </div>
            <button className="btn block" onClick={onVisualCrop}>
              框选裁剪（可视化）
            </button>
            <button className="btn ghost block" onClick={onResetCrop}>
              重新检测票面边界
            </button>
          </section>
        ) : (
          <div className="hint-line pad">在左侧或预览里点一张发票，可单独调裁切与缩放</div>
        )}
      </div>
    </aside>
  );
}

function Num({
  label,
  value,
  onChange,
  min = 0,
  max = 40,
  step = 0.5,
  suffix = 'mm',
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`num${suffix === '%' ? ' num-pct' : ''}${disabled ? ' disabled' : ''}`}>
      {label !== '' && <span>{label}</span>}
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (Number.isNaN(v)) return;
          onChange(Math.min(max, Math.max(min, v)));
        }}
      />
      <i>{suffix}</i>
    </label>
  );
}
