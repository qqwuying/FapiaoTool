const path = require('node:path');
const fs = require('node:fs/promises');

// 只保留中文与英文的语言包，其余 50 个 .lproj 全部删掉。
// 这些是 Chromium 的界面翻译资源，与本应用无关，但每个约 2MB。
const KEEP = new Set(['en', 'en_GB', 'en_AU', 'zh_CN', 'zh_TW', 'zh_HK']);

async function sizeOf(target) {
  const stat = await fs.stat(target).catch(() => null);
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.size;
  const entries = await fs.readdir(target, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const entry of entries) {
    total += await sizeOf(path.join(target, entry.name));
  }
  return total;
}

/** Windows：locales/*.pak 只保留中英文 */
async function pruneWinLocales(appOutDir) {
  const localesDir = path.join(appOutDir, 'locales');
  const keep = new Set(['en-US.pak', 'zh-CN.pak', 'zh-TW.pak']);
  const entries = await fs.readdir(localesDir).catch(() => null);
  if (!entries) return;
  let removed = 0;
  let freed = 0;
  for (const name of entries) {
    if (!name.endsWith('.pak') || keep.has(name)) continue;
    const target = path.join(localesDir, name);
    freed += await sizeOf(target);
    await fs.rm(target, { force: true });
    removed += 1;
  }
  console.log(`  • 精简语言包 removed=${removed} freed=${(freed / 1024 / 1024).toFixed(1)}MB`);
}

module.exports = async function afterPack(context) {
  const platform = context.packager?.platform?.name ?? '';
  if (platform === 'windows' || platform === 'win32') {
    await pruneWinLocales(context.appOutDir);
    return;
  }

  const { appOutDir, packager } = context;
  const product = packager.appInfo.productFilename;
  const resDir = path.join(
    appOutDir,
    `${product}.app`,
    'Contents',
    'Frameworks',
    'Electron Framework.framework',
    'Versions',
    'A',
    'Resources',
  );

  const entries = await fs.readdir(resDir).catch(() => null);
  if (!entries) return;

  let removed = 0;
  let freed = 0;
  for (const name of entries) {
    if (!name.endsWith('.lproj')) continue;
    const lang = name.slice(0, -'.lproj'.length);
    if (KEEP.has(lang)) continue;
    const target = path.join(resDir, name);
    freed += await sizeOf(target);
    await fs.rm(target, { recursive: true, force: true });
    removed += 1;
  }
  console.log(`  • 精简语言包 removed=${removed} freed=${(freed / 1024 / 1024).toFixed(1)}MB`);
};
