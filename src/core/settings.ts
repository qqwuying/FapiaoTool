/** 应用设置：持久化在 localStorage，跨启动保留。 */

export type ThemeMode = 'light' | 'dark' | 'auto';

export interface AppSettings {
  /** 皮肤：白天 / 夜晚 / 跟随系统 */
  theme: ThemeMode;
  /** 上次使用的全局缩放百分比 */
  lastScale: number;
  /** 默认保存目录，空字符串表示系统"下载"目录 */
  saveDir: string;
  /** 导出成功后提示"是否打开文件" */
  openAfterExport: boolean;
  /** 启动时检查新版本并提醒 */
  updateCheck: boolean;
}

const KEY = 'fapiao.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'auto',
  lastScale: 70,
  saveDir: '',
  openAfterExport: true,
  updateCheck: true,
};

export const THEME_LABEL: Record<ThemeMode, string> = {
  light: '白天',
  dark: '夜晚',
  auto: '跟随系统',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return normalize({ ...DEFAULT_SETTINGS, ...parsed });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(normalize(settings)));
  } catch {
    // 存储不可用时静默降级，不影响主流程
  }
}

function normalize(input: AppSettings): AppSettings {
  const theme: ThemeMode =
    input.theme === 'light' || input.theme === 'dark' || input.theme === 'auto' ? input.theme : 'auto';
  const scale = Math.min(150, Math.max(50, Math.round(Number(input.lastScale) || 70)));
  return {
    theme,
    lastScale: scale,
    saveDir: typeof input.saveDir === 'string' ? input.saveDir : '',
    openAfterExport: input.openAfterExport !== false,
    updateCheck: input.updateCheck !== false,
  };
}

/** 当前实际生效的皮肤（auto 按系统偏好解析） */
export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode !== 'auto') return mode;
  const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  return prefersDark ? 'dark' : 'light';
}
