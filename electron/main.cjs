const { app, BrowserWindow, ipcMain, dialog, shell, protocol, Menu, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const DIST_DIR = path.join(__dirname, '..', 'dist');
const SCHEME = 'fapiao';

let win = null;

// 常驻的隐藏打印窗口：复用同一个 BrowserWindow，避免每次点打印都重建渲染进程。
// 打印的是普通 HTML 页面（页面图 + A4 样式），而不是 PDF 查看器——
// Chromium 的 PDF 插件在 webContents.print() 下打不出内容（表现为白纸）。
let printWin = null;

/** 取得（或创建）常驻隐藏打印窗口 */
function getPrintWindow() {
  if (printWin && !printWin.isDestroyed()) return printWin;
  printWin = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  printWin.on('closed', () => {
    printWin = null;
  });
  return printWin;
}

// 让 macOS 系统对话框（Print Panel / File Open / Save As）显示中文。
// 系统默认如果 App Bundle 里 zh_CN.lproj 没有实际 strings 文件，会回退到英文。
// 这里显式把 Electron 进程 locale 锁到 zh-CN。
if (process.platform === 'darwin') {
  app.commandLine.appendSwitch('lang', 'zh-CN');
}

// 打包后页面走自定义协议，而不是 file://，
// 这样 pdf.js 的 module worker 才能按正常同源规则加载。
protocol.registerSchemesAsPrivileged([
  {
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
]);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.pdf': 'application/pdf',
};

function registerProtocol() {
  protocol.handle(SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      const filePath = path.join(DIST_DIR, rel || 'index.html');
      if (!filePath.startsWith(DIST_DIR)) {
        return new Response('forbidden', { status: 403 });
      }
      const data = await fs.readFile(filePath);
      return new Response(data, {
        headers: { 'content-type': MIME[path.extname(filePath)] ?? 'application/octet-stream' },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 1120,
    minHeight: 720,
    backgroundColor: '#eceff2',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    // macOS 用无边框标题栏把红绿灯嵌进自定义顶栏；Windows 保留系统标准标题栏
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 } } : {}),
    // Windows 不显示顶部菜单栏（本来就是空的英文项）；Mac 保留系统 App 菜单
    ...(isMac ? {} : { autoHideMenuBar: true }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (devServerUrl) {
    win.loadURL(devServerUrl);
  } else {
    win.loadURL(`${SCHEME}://app/index.html`);
  }
}

app.whenReady().then(() => {
  // Windows 彻底去掉默认应用菜单（空壳英文 File/Edit/View 等）
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

  registerProtocol();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

/** 选择并读取发票 PDF：单个或多个都能选，返回文件名与字节 */
ipcMain.handle('app:openInvoices', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: '选择发票 PDF',
    filters: [{ name: 'PDF 发票', extensions: ['pdf'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (result.canceled || result.filePaths.length === 0) return [];

  const files = [];
  for (const filePath of result.filePaths) {
    try {
      const buf = await fs.readFile(filePath);
      files.push({ name: path.basename(filePath), path: filePath, data: new Uint8Array(buf) });
    } catch (err) {
      console.error('读取失败', filePath, err);
    }
  }
  return files;
});

/** 目标目录：用户设置优先，否则系统"下载" */
function resolveDir(dir) {
  return dir && typeof dir === 'string' && dir.trim() ? dir : app.getPath('downloads');
}

/** 同名文件加序号，避免直接覆盖 */
async function uniquePath(target) {
  const ext = path.extname(target);
  const base = target.slice(0, target.length - ext.length);
  let candidate = target;
  let n = 1;
  for (;;) {
    try {
      await fs.access(candidate);
      candidate = `${base} (${n++})${ext}`;
    } catch {
      return candidate;
    }
  }
}

/** 保存导出的 PDF：默认直接写入下载目录，设置里可改成每次询问 */
ipcMain.handle('app:savePdf', async (_event, payload) => {
  const data = Buffer.from(payload.data);
  const dir = resolveDir(payload.saveDir);
  const defaultName = payload?.defaultName || '发票排版.pdf';

  let target;
  if (payload?.ask) {
    const result = await dialog.showSaveDialog(win, {
      title: '导出 PDF',
      defaultPath: path.join(dir, defaultName),
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    target = result.filePath;
  } else {
    await fs.mkdir(dir, { recursive: true });
    target = await uniquePath(path.join(dir, defaultName));
  }

  await fs.writeFile(target, data);
  return { ok: true, path: target };
});

/** 系统默认目录，供导出弹窗展示 */
ipcMain.handle('app:getPaths', () => ({
  downloads: app.getPath('downloads'),
  documents: app.getPath('documents'),
}));

/** 选择一个目录，供设置里指定默认保存位置 */
ipcMain.handle('app:chooseFolder', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: '选择默认保存目录',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: false };
  return { ok: true, path: result.filePaths[0] };
});

/** 用系统默认程序打开生成的文件 */
ipcMain.handle('app:openFile', async (_event, filePath) => {
  const err = await shell.openPath(filePath);
  return err ? { ok: false, message: err } : { ok: true };
});

/**
 * 检查更新：读 GitHub 最新正式 Release。
 * 变更内容直接用 Release 说明（body），保证与应用商店/仓库里的发布说明一致。
 * 用 net.fetch 而不是 Node 的 fetch，前者走 Chromium 网络栈，能沿用系统代理设置。
 */
ipcMain.handle('app:checkUpdate', async () => {
  const repo = 'qqwuying/FapiaoTool';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await net.fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'FapiaoTool-UpdateCheck',
      },
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        message: res.status === 404 ? '尚未发布任何版本' : `GitHub 返回 ${res.status}`,
      };
    }
    const data = await res.json();
    return {
      ok: true,
      current: app.getVersion(),
      latest: String(data.tag_name || '').replace(/^v/i, ''),
      name: typeof data.name === 'string' ? data.name : '',
      notes: typeof data.body === 'string' ? data.body : '',
      url: data.html_url || `https://github.com/${repo}/releases/latest`,
      publishedAt: data.published_at || '',
    };
  } catch (err) {
    const aborted = err && err.name === 'AbortError';
    return { ok: false, message: aborted ? '请求超时，请检查网络' : String((err && err.message) || err) };
  } finally {
    clearTimeout(timer);
  }
});

/** 用系统浏览器打开外部链接（更新提示里的"前往下载"） */
ipcMain.handle('app:openExternal', async (_event, url) => {
  const target = String(url || '');
  if (!/^https?:\/\//i.test(target)) return { ok: false, message: '无效链接' };
  await shell.openExternal(target);
  return { ok: true };
});

/**
 * 旧的"打印"：生成 PDF 落到保存目录，再交系统默认阅读器打开。
 * 保留作备选（正常打印走 app:printPages）。
 */
ipcMain.handle('app:printPdf', async (_event, payload) => {
  const dir = resolveDir(payload.saveDir);
  await fs.mkdir(dir, { recursive: true });
  const name = payload?.defaultName || `发票打印_${Date.now()}.pdf`;
  const file = await uniquePath(path.join(dir, name));
  await fs.writeFile(file, Buffer.from(payload.data));
  const err = await shell.openPath(file);
  if (err) return { ok: false, message: err, path: file };
  return { ok: true, path: file };
});

/**
 * 打印页面图：
 * 1. 渲染进程把排版好的 A4 PDF 逐页栅格化成 PNG（约 288dpi）
 * 2. 主进程写临时目录：每页一个 PNG + 一个 A4 满版的打印用 HTML
 * 3. 隐藏窗口加载 HTML，等图片解码完成后调 webContents.print() 弹系统打印对话框
 * 4. 立即返回让界面恢复，最终结果通过 print:status 推送
 *
 * 不用 Chromium PDF 查看器打印，是因为它对插件内容打不出东西（白纸）。
 */
ipcMain.handle('app:printPages', async (event, payload) => {
  const pages = Array.isArray(payload?.pages) ? payload.pages : [];
  if (pages.length === 0) return { ok: false, message: '没有可打印的页面' };

  const workDir = path.join(app.getPath('temp'), `fapiao_print_${process.pid}_${Date.now()}`);
  const htmlFile = path.join(workDir, 'print.html');

  try {
    await fs.mkdir(workDir, { recursive: true });
    const names = [];
    for (let i = 0; i < pages.length; i++) {
      const name = `page-${i + 1}.png`;
      await fs.writeFile(path.join(workDir, name), Buffer.from(pages[i]));
      names.push(name);
    }

    const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  @page { size: A4; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  .page { width: 210mm; height: 297mm; overflow: hidden; page-break-after: always; break-after: page; }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .page img { display: block; width: 100%; height: 100%; object-fit: contain; }
</style></head><body>
${names.map((n) => `<div class="page"><img src="./${n}" alt=""></div>`).join('\n')}
</body></html>`;
    await fs.writeFile(htmlFile, html, 'utf8');
  } catch (err) {
    fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, message: `准备打印页失败：${err?.message ?? err}` };
  }

  let w;
  try {
    w = getPrintWindow();
    await w.loadFile(htmlFile);
    // 等所有页面图解码完成，避免打印到一半图片还没画出来
    await w.webContents.executeJavaScript(
      'Promise.all(Array.from(document.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; })))).then(() => true)',
      true,
    );
  } catch (err) {
    fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, message: `加载打印页失败：${err?.message ?? err}` };
  }

  const sender = event.sender;
  let settled = false;

  const finish = (result) => {
    if (settled) return;
    settled = true;
    fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    try {
      if (!sender.isDestroyed()) sender.send('print:status', result);
    } catch {
      // 渲染进程已关闭时忽略
    }
  };

  try {
    // macOS 上把应用前置，避免打印面板被别的窗口盖住
    if (process.platform === 'darwin') app.focus({ steal: true });

    w.webContents.print(
      {
        silent: false,
        printBackground: true,
        pageSize: 'A4',
        margins: { marginType: 'none' },
        scaleFactor: 100,
      },
      (success, failureReason) => {
        if (success) return finish({ state: 'done' });
        if (/cancel/i.test(String(failureReason || ''))) return finish({ state: 'canceled' });
        finish({ state: 'failed', message: failureReason || '打印失败' });
      },
    );
  } catch (err) {
    fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    return { ok: false, message: String(err) };
  }

  // 兜底清理：如果 callback 一直没来，5 分钟后删掉临时目录
  setTimeout(() => fs.rm(workDir, { recursive: true, force: true }).catch(() => {}), 5 * 60 * 1000).unref?.();

  return { ok: true, started: true };
});
