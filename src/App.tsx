import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { A4Preview } from './components/A4Preview';
import { CropDialog } from './components/CropDialog';
import { ExportDialog } from './components/ExportDialog';
import { InvoiceList } from './components/InvoiceList';
import { ParamsPanel } from './components/ParamsPanel';
import { PrintPreviewDialog } from './components/PrintPreviewDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { UpdateDialog } from './components/UpdateDialog';
import { buildPdf } from './core/export';
import { computeLayout, groupInvoices, sumAmount } from './core/layout';
import { loadSettings, resolveTheme, saveSettings, type AppSettings } from './core/settings';
import { compareVersions, type UpdateInfo } from './core/update';
import type { InvoiceItem, PageSetup, Rect } from './core/types';
import { detectCrop, extractMeta, openSource, renderCroppedBitmap, type PdfDoc } from './render/pdf';

const BASE_SETUP: PageSetup = {
  paper: { w: 210, h: 297 },
  margin: { l: 5, t: 2, r: 2, b: 2 },
  gap: { x: 2, y: 2 },
  grid: { cols: 1, rows: 2 },
  spacing: 'gap',
  globalScale: 100,
  scaleMode: 'scale',
  cropLines: false,
  footer: false,
};

interface Toast {
  text: string;
  kind: 'ok' | 'err';
}

export default function App() {
  const [items, setItems] = useState<InvoiceItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [setup, setSetup] = useState<PageSetup>(() => ({ ...BASE_SETUP, globalScale: settings.lastScale }));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [bitmapVersion, setBitmapVersion] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [downloadDir, setDownloadDir] = useState('');
  const [notice, setNotice] = useState<{ path: string } | null>(null);
  const [focus, setFocus] = useState({ page: 0, token: 0 });
  const [printOpen, setPrintOpen] = useState(false);
  const [printBytes, setPrintBytes] = useState<Uint8Array | null>(null);
  /** 正在可视化裁剪的发票 id */
  const [cropTargetId, setCropTargetId] = useState<string | null>(null);
  /** 检查更新：发现的新版本 */
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkState, setCheckState] = useState<{
    status: 'idle' | 'checking' | 'latest' | 'error';
    message?: string;
  }>({ status: 'idle' });

  const sourcesRef = useRef(new Map<string, { name: string; bytes: Uint8Array }>());
  const docsRef = useRef(new Map<string, PdfDoc>());
  const bitmapsRef = useRef(new Map<string, HTMLCanvasElement>());
  const importedKeys = useRef(new Set<string>());
  const seq = useRef(0);
  const cropTimer = useRef<number | null>(null);

  const layout = useMemo(() => computeLayout(items, setup), [items, setup]);
  const total = useMemo(() => sumAmount(items), [items]);
  const selected = useMemo(() => items.find((it) => it.id === selectedId) ?? null, [items, selectedId]);
  const cropTarget = useMemo(
    () => items.find((it) => it.id === cropTargetId) ?? null,
    [items, cropTargetId],
  );

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  /** 检查更新：manual 为手动触发（失败/已最新时给出提示），自动检查静默失败 */
  const checkUpdate = useCallback(async (manual: boolean) => {
    const bridge = window.fapiao;
    if (!bridge?.checkUpdate) {
      if (manual) setToast({ text: '当前环境不支持检查更新', kind: 'err' });
      return;
    }
    setCheckState({ status: 'checking' });
    try {
      const res = await bridge.checkUpdate();
      try {
        localStorage.setItem('fapiao.update.lastCheck', String(Date.now()));
      } catch {
        // 存储不可用不影响检查本身
      }
      if (!res.ok) {
        const msg = res.message || '网络不可用';
        setCheckState({ status: 'error', message: msg });
        if (manual) setToast({ text: `检查更新失败：${msg}`, kind: 'err' });
        return;
      }
      const current = res.current || __APP_VERSION__;
      const latest = res.latest || '';
      if (latest && compareVersions(latest, current) > 0) {
        setCheckState({ status: 'idle' });
        setUpdateInfo({
          current,
          latest,
          name: res.name,
          notes: res.notes || '',
          url: res.url || 'https://github.com/qqwuying/FapiaoTool/releases/latest',
          publishedAt: res.publishedAt,
        });
      } else {
        setCheckState({ status: 'latest' });
        if (manual) setToast({ text: `已是最新版本（v${current}）`, kind: 'ok' });
      }
    } catch (err) {
      setCheckState({ status: 'error', message: message(err) });
      if (manual) setToast({ text: `检查更新失败：${message(err)}`, kind: 'err' });
    }
  }, []);

  /** 启动后延迟静默检查一次；24 小时内不重复，可在设置里关闭 */
  const autoChecked = useRef(false);
  useEffect(() => {
    if (!settings.updateCheck || autoChecked.current) return;
    autoChecked.current = true;
    let last = 0;
    try {
      last = Number(localStorage.getItem('fapiao.update.lastCheck') || 0);
    } catch {
      last = 0;
    }
    if (Date.now() - last < 24 * 60 * 60 * 1000) return;
    const timer = window.setTimeout(() => void checkUpdate(false), 4000);
    return () => window.clearTimeout(timer);
  }, [settings.updateCheck, checkUpdate]);

  /** 标记运行平台，顶栏留白按平台区分（macOS 需要给红绿灯让位） */
  useEffect(() => {
    document.documentElement.dataset.platform = window.fapiao?.platform ?? 'web';
  }, []);

  /** 设置落盘 + 应用皮肤（auto 跟随系统） */
  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.theme = resolveTheme(settings.theme);
    if (settings.theme !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme('auto');
    };
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings]);

  /** 记住上次选择的缩放比例 */
  useEffect(() => {
    setSettings((prev) =>
      prev.lastScale === setup.globalScale ? prev : { ...prev, lastScale: setup.globalScale },
    );
  }, [setup.globalScale]);

  /** 导入：解析页码、检测裁切、抽取票面信息、生成预览位图 */
  const importFiles = useCallback(async (files: { name: string; bytes: Uint8Array }[]) => {
    if (files.length === 0) return;
    setBusy('正在解析发票…');

    const created: InvoiceItem[] = [];
    let skipped = 0;

    for (const file of files) {
      const key = `${file.name}#${file.bytes.byteLength}`;
      if (importedKeys.current.has(key)) {
        skipped += 1;
        continue;
      }
      importedKeys.current.add(key);

      try {
        const { doc, pages } = await openSource(file.bytes);
        const sourceId = `src_${++seq.current}`;
        sourcesRef.current.set(sourceId, { name: file.name, bytes: file.bytes });
        docsRef.current.set(sourceId, doc);

        for (const page of pages) {
          setBusy(`正在解析 ${created.length + 1} 张…`);
          const detected = await detectCrop(doc, page.index, page.size);
          const meta = await extractMeta(doc, page.index);
          const id = `it_${++seq.current}`;
          const item: InvoiceItem = {
            id,
            sourceId,
            pageIndex: page.index,
            name: pages.length > 1 ? `${file.name} 第 ${page.index + 1} 页` : file.name,
            pageSize: page.size,
            crop: detected.rect,
            scale: 1,
            meta,
            cropMode: detected.status === 'ok' ? 'auto' : 'default',
          };
          const bitmap = await renderCroppedBitmap(doc, page.index, item.crop, page.size);
          bitmapsRef.current.set(id, bitmap);
          created.push(item);
        }
      } catch (err) {
        console.error(err);
        setToast({ text: `无法解析 ${file.name}，可能已加密或不是 PDF`, kind: 'err' });
      }
    }

    if (created.length > 0) {
      // 同票种同尺寸的放一起，火车票归火车票，避免一次导入后交叉排列
      const grouped = groupInvoices(created);
      setItems((prev) => [...prev, ...grouped]);
      setBitmapVersion((v) => v + 1);
      setSelectedId(grouped[0].id);
    }
    setBusy(null);
    if (skipped > 0) {
      setToast({ text: `已跳过 ${skipped} 个重复文件`, kind: 'ok' });
    } else if (created.length === 0) {
      setToast({ text: '没有可用的发票', kind: 'err' });
    }
  }, []);

  const handleImport = useCallback(async () => {
    const bridge = window.fapiao;
    if (!bridge) {
      setToast({ text: '未检测到桌面环境，请在应用窗口内使用导入', kind: 'err' });
      return;
    }
    const files = await bridge.openInvoices();
    if (!files.length) return;
    await importFiles(files.map((f) => ({ name: f.name, bytes: new Uint8Array(f.data) })));
  }, [importFiles]);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      const pdfs = Array.from(e.dataTransfer.files).filter((f) => f.name.toLowerCase().endsWith('.pdf'));
      if (pdfs.length === 0) return;
      const payload = await Promise.all(
        pdfs.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })),
      );
      await importFiles(payload);
    },
    [importFiles],
  );

  const moveItem = useCallback((fromId: string, toId: string) => {
    setItems((prev) => {
      const from = prev.findIndex((it) => it.id === fromId);
      const to = prev.findIndex((it) => it.id === toId);
      if (from < 0 || to < 0) return prev;
      const next = prev.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }, []);

  const deleteItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    bitmapsRef.current.delete(id);
    setSelectedId((cur) => (cur === id ? null : cur));
    setBitmapVersion((v) => v + 1);
  }, []);

  const clearAll = useCallback(() => {
    items.forEach((it) => bitmapsRef.current.delete(it.id));
    docsRef.current.forEach((doc) => doc.destroy().catch(() => undefined));
    docsRef.current.clear();
    sourcesRef.current.clear();
    importedKeys.current.clear();
    setItems([]);
    setSelectedId(null);
    setBitmapVersion((v) => v + 1);
  }, [items]);

  /** 手动改裁切框：立即更新排版，并重渲染该张位图 */
  const changeCrop = useCallback(
    (patch: Partial<Rect>) => {
      if (!selected) return;
      const pageSize = selected.pageSize;
      const next: Rect = { ...selected.crop, ...patch };
      next.x = clamp(next.x, 0, pageSize.w - 5);
      next.y = clamp(next.y, 0, pageSize.h - 5);
      next.w = clamp(next.w, 5, pageSize.w - next.x);
      next.h = clamp(next.h, 5, pageSize.h - next.y);
      const targetId = selected.id;
      const pageIndex = selected.pageIndex;
      const sourceId = selected.sourceId;

      setItems((prev) =>
        prev.map((it) => (it.id === targetId ? { ...it, crop: next, cropMode: 'manual' } : it)),
      );

      if (cropTimer.current) window.clearTimeout(cropTimer.current);
      cropTimer.current = window.setTimeout(async () => {
        const doc = docsRef.current.get(sourceId);
        if (!doc) return;
        const bitmap = await renderCroppedBitmap(doc, pageIndex, next, pageSize);
        bitmapsRef.current.set(targetId, bitmap);
        setBitmapVersion((v) => v + 1);
      }, 120);
    },
    [selected],
  );

  const resetCrop = useCallback(async () => {
    if (!selected) return;
    const doc = docsRef.current.get(selected.sourceId);
    if (!doc) return;
    setBusy('重新检测票面边界…');
    const detected = await detectCrop(doc, selected.pageIndex, selected.pageSize);
    const bitmap = await renderCroppedBitmap(doc, selected.pageIndex, detected.rect, selected.pageSize);
    bitmapsRef.current.set(selected.id, bitmap);
    setItems((prev) =>
      prev.map((it) =>
        it.id === selected.id
          ? { ...it, crop: detected.rect, cropMode: detected.status === 'ok' ? 'auto' : 'default' }
          : it,
      ),
    );
    setBitmapVersion((v) => v + 1);
    setBusy(null);
  }, [selected]);

  /** 保存可视化裁剪结果：更新裁切框 + 重渲染该张位图 */
  const applyManualCrop = useCallback(
    async (id: string, rect: Rect) => {
      const item = items.find((it) => it.id === id);
      if (!item) return;
      setCropTargetId(null);
      const doc = docsRef.current.get(item.sourceId);
      if (!doc) return;
      const bitmap = await renderCroppedBitmap(doc, item.pageIndex, rect, item.pageSize);
      bitmapsRef.current.set(id, bitmap);
      setItems((prev) =>
        prev.map((it) => (it.id === id ? { ...it, crop: rect, cropMode: 'manual' } : it)),
      );
      setBitmapVersion((v) => v + 1);
      setToast({ text: '已保存手动裁剪', kind: 'ok' });
    },
    [items],
  );

  /** 打开某张发票的可视化裁剪弹窗 */
  const openCropDialog = useCallback((id: string) => {
    setSelectedId(id);
    setCropTargetId(id);
  }, []);

  const makePdf = useCallback(async () => {
    const sources = new Map<string, Uint8Array>();
    sourcesRef.current.forEach((v, k) => sources.set(k, v.bytes));
    return buildPdf({
      sources,
      items,
      layout,
      setup: layout.effective,
      footer: setup.footer,
      total,
    });
  }, [items, layout, setup.footer, total]);

  /** 点导出：先弹窗确认文件名与目录，默认指向下载目录 */
  const openExport = useCallback(async () => {
    const bridge = window.fapiao;
    if (!bridge) {
      setToast({ text: '未检测到桌面环境，无法保存文件', kind: 'err' });
      return;
    }
    const paths = await bridge.getPaths();
    setDownloadDir(settings.saveDir || paths.downloads);
    setExportOpen(true);
  }, [settings.saveDir]);

  const doExport = useCallback(
    async ({ dir, name, remember }: { dir: string; name: string; remember: boolean }) => {
      setExportOpen(false);
      if (remember) updateSettings({ saveDir: dir });
      setBusy('正在生成 PDF…');
      try {
        const bytes = await makePdf();
        const res = await window.fapiao?.savePdf({ defaultName: name, data: bytes, saveDir: dir });
        if (res?.ok && res.path) {
          if (settings.openAfterExport) setNotice({ path: res.path });
          else setToast({ text: `已导出：${res.path}`, kind: 'ok' });
        } else {
          setToast({ text: `保存失败：${res?.message ?? '未知原因'}`, kind: 'err' });
        }
      } catch (err) {
        setToast({ text: `导出失败：${message(err)}`, kind: 'err' });
      } finally {
        setBusy(null);
      }
    },
    [makePdf, settings.openAfterExport, updateSettings],
  );

  const openExported = useCallback(async () => {
    if (!notice) return;
    const res = await window.fapiao?.openFile(notice.path);
    if (res && !res.ok) setToast({ text: `打开失败：${res.message ?? ''}`, kind: 'err' });
    setNotice(null);
  }, [notice]);

  /** 点打印：先生成排版 PDF，再打开打印预览，确认后调系统打印机 */
  const handlePrint = useCallback(async () => {
    setBusy('正在生成打印预览…');
    try {
      const bytes = await makePdf();
      setPrintBytes(bytes);
      setPrintOpen(true);
    } catch (err) {
      setToast({ text: `生成预览失败：${message(err)}`, kind: 'err' });
    } finally {
      setBusy(null);
    }
  }, [makePdf]);

  /** 打印最终结果由主进程异步推送（用户点打印/取消/失败） */
  useEffect(() => {
    const off = window.fapiao?.onPrintStatus?.((status) => {
      if (status.state === 'done') setToast({ text: '打印任务已发送', kind: 'ok' });
      else if (status.state === 'canceled') setToast({ text: '已取消打印', kind: 'ok' });
      else setToast({ text: `打印失败：${status.message || '未知原因'}`, kind: 'err' });
    });
    return () => off?.();
  }, []);

  /** 点左侧列表：选中并把预览滚到它所在的 A4 页（页码从布局结果里查，流式装箱每页张数不固定） */
  const focusItem = useCallback(
    (id: string) => {
      setSelectedId(id);
      let page = 0;
      for (const p of layout.pages) {
        if (p.items.some((pl) => pl.itemId === id)) {
          page = p.index;
          break;
        }
      }
      setFocus((prev) => ({ page, token: prev.token + 1 }));
    },
    [layout.pages],
  );

  return (
    <div
      className="app"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={handleDrop}
    >
      <header className="topbar">
        <div className="brand">
          <span className="logo">票</span>
          <div className="brand-text">
            <b>FapiaoTool</b>
            <em>发票裁切拼版 · A4 排版打印</em>
          </div>
        </div>

        <div className="stats">
          <span>
            <b>{items.length}</b> 张
          </span>
          <span>
            <b>{layout.pageCount}</b> 页
          </span>
          <span>
            <b>{total > 0 ? `¥${total.toFixed(2)}` : '—'}</b> 合计
          </span>
        </div>

        <div className="actions">
          <button className="btn ghost icon" onClick={() => setShowSettings(true)} title="设置">
            设置
          </button>
          <button className="btn ghost" onClick={handleImport}>
            导入发票
          </button>
          <button className="btn ghost" onClick={clearAll} disabled={items.length === 0}>
            清空
          </button>
          <button className="btn ghost" onClick={handlePrint} disabled={items.length === 0}>
            打印
          </button>
          <button className="btn" onClick={openExport} disabled={items.length === 0}>
            导出 PDF
          </button>
        </div>
      </header>

      <main className="workspace">
        <InvoiceList
          items={items}
          selectedId={selectedId}
          bitmaps={bitmapsRef.current}
          bitmapVersion={bitmapVersion}
          onSelect={focusItem}
          onDelete={deleteItem}
          onMove={moveItem}
          onCrop={openCropDialog}
        />
        <A4Preview
          layout={layout}
          items={items}
          setup={layout.effective}
          bitmaps={bitmapsRef.current}
          bitmapVersion={bitmapVersion}
          selectedId={selectedId}
          total={total}
          focus={focus}
          onSelect={(id) => setSelectedId(id || null)}
          onImport={handleImport}
        />
        <ParamsPanel
          setup={setup}
          onSetup={setSetup}
          item={selected}
          onUpdateItem={(patch) => {
            if (!selected) return;
            setItems((prev) => prev.map((it) => (it.id === selected.id ? { ...it, ...patch } : it)));
          }}
          onCropChange={changeCrop}
          onResetCrop={resetCrop}
          onVisualCrop={() => selected && openCropDialog(selected.id)}
          warnings={layout.warnings}
        />
      </main>

      {busy && (
        <div className="busy">
          <span className="spinner" />
          {busy}
        </div>
      )}
      {toast && <div className={`toast ${toast.kind}`}>{toast.text}</div>}

      {notice && (
        <div className="notice">
          <div className="notice-text">
            <b>已导出</b>
            <span title={notice.path}>{fileName(notice.path)}</span>
          </div>
          <button className="btn small" onClick={openExported}>
            打开文件
          </button>
          <label className="check tiny">
            <input
              type="checkbox"
              checked={false}
              onChange={(e) => {
                if (e.target.checked) updateSettings({ openAfterExport: false });
              }}
            />
            <span>以后不再提醒</span>
          </label>
          <button className="btn ghost small" onClick={() => setNotice(null)}>
            关闭
          </button>
        </div>
      )}

      {exportOpen && (
        <ExportDialog
          defaultName={`发票排版_${stamp()}.pdf`}
          defaultDir={downloadDir}
          onCancel={() => setExportOpen(false)}
          onConfirm={doExport}
        />
      )}

      {printOpen && printBytes && (
        <PrintPreviewDialog
          bytes={printBytes}
          defaultName={`发票打印_${stamp()}.pdf`}
          onClose={() => setPrintOpen(false)}
        />
      )}

      {cropTarget && cropTargetId && (
        <CropDialog
          item={cropTarget}
          doc={docsRef.current.get(cropTarget.sourceId)!}
          onCancel={() => setCropTargetId(null)}
          onSave={(rect) => applyManualCrop(cropTargetId, rect)}
        />
      )}

      {showSettings && (
        <SettingsDialog
          settings={settings}
          onChange={updateSettings}
          onClose={() => setShowSettings(false)}
          version={__APP_VERSION__}
          onCheckUpdate={() => void checkUpdate(true)}
          checkStatus={checkState.status}
          checkMessage={checkState.message}
        />
      )}

      {/* 更新弹窗必须排在设置弹窗之后，否则会被设置面板盖住 */}
      {updateInfo && <UpdateDialog info={updateInfo} onClose={() => setUpdateInfo(null)} />}
    </div>
  );
}

function fileName(p: string): string {
  const parts = p.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

function clamp(n: number, min: number, max: number): number {
  if (Number.isNaN(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
