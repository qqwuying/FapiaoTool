import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, '.tmp');
await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [path.join(root, 'scripts', 'smoke.entry.ts')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: path.join(outDir, 'smoke.entry.mjs'),
  logLevel: 'error',
});

const mod = await import(path.join(outDir, 'smoke.entry.mjs'));
const { checks, pdf } = await mod.run();

let failed = 0;
for (const c of checks) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.detail ? `  [${c.detail}]` : ''}`);
}

const outPdf = path.join(outDir, 'smoke-out.pdf');
await writeFile(outPdf, Buffer.from(pdf));
console.log(`\n输出样例：${outPdf}`);
console.log(`${checks.length - failed}/${checks.length} 通过`);
process.exit(failed === 0 ? 0 : 1);
