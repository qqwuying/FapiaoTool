import { cp, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';

// pdf.js 处理中文 PDF 时需要 cmaps（预定义字符集映射）与 standard_fonts（基础字体），
// 二者都从 node_modules 复制到 public/，由 dev server 与 vite build 分别提供。
const root = path.resolve(import.meta.dirname, '..');
const srcRoot = path.join(root, 'node_modules', 'pdfjs-dist');
const publicDir = path.join(root, 'public');

await mkdir(publicDir, { recursive: true });

for (const dir of ['cmaps', 'standard_fonts']) {
  const src = path.join(srcRoot, dir);
  const dest = path.join(publicDir, dir);
  const existing = await readdir(dest).catch(() => null);
  if (existing && existing.length > 0) {
    console.log(`pdfjs 资源已就绪：public/${dir}（${existing.length} 个文件）`);
    continue;
  }
  await cp(src, dest, { recursive: true });
  const copied = await readdir(dest);
  console.log(`已复制：public/${dir}（${copied.length} 个文件）`);
}
