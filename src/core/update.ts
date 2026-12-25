/** 版本比较与更新提示相关的小工具。 */

export interface UpdateInfo {
  /** 当前安装版本 */
  current: string;
  /** 最新版本号（不含 v 前缀） */
  latest: string;
  /** Release 标题 */
  name?: string;
  /** Release 说明原文 */
  notes: string;
  /** Release 页面地址 */
  url: string;
  publishedAt?: string;
}

/**
 * 逐段比较版本号，返回 1 / 0 / -1。
 * 必须按数值比较，字符串比较会把 0.2.10 判成小于 0.2.9。
 */
export function compareVersions(a: string, b: string): number {
  const norm = (v: string) =>
    String(v || '')
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((s) => Number.parseInt(s, 10) || 0);
  const x = norm(a);
  const y = norm(b);
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** 把 Release 说明的 Markdown 清成可直接展示的纯文本行 */
export function plainNotes(raw: string): string {
  const lines = String(raw || '')
    .replace(/\r\n/g, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n');

  const out: string[] = [];
  for (const original of lines) {
    const line = original.trimEnd();
    // 表格分隔行（|---|:--:|）直接丢弃
    if (/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(line) && line.includes('-')) continue;
    // 表格数据行：单元格用两个空格连接
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const cells = line
        .replace(/^\s*\|/, '')
        .replace(/\|\s*$/, '')
        .split('|')
        .map((c) => cleanInline(c.trim()))
        .filter(Boolean);
      if (cells.length) out.push(cells.join('   '));
      continue;
    }
    out.push(
      cleanInline(
        line
          .replace(/^#{1,6}\s*/, '')
          .replace(/^\s{0,3}[-*+]\s+/, '• ')
          .replace(/^\s{0,3}>\s?/, ''),
      ),
    );
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 去掉行内的加粗、代码、链接等标记 */
function cleanInline(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}
