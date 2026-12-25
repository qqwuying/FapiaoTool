export interface OpenedFile {
  name: string;
  path: string;
  data: Uint8Array;
}

export interface SaveResult {
  ok: boolean;
  path?: string;
  message?: string;
  canceled?: boolean;
  /** 打印已发起（结果通过 print:status 推送） */
  started?: boolean;
}

/** 打印最终结果（主进程异步推送） */
export interface PrintStatus {
  state: 'done' | 'canceled' | 'failed';
  message?: string;
}

export interface ChooseFolderResult {
  ok: boolean;
  path?: string;
}

/** 检查更新的结果（数据来自 GitHub 最新 Release） */
export interface UpdateCheckResult {
  ok: boolean;
  /** 当前安装的版本 */
  current?: string;
  /** 最新版本的版本号（已去掉 v 前缀） */
  latest?: string;
  /** Release 标题 */
  name?: string;
  /** Release 说明原文，作为变更内容展示 */
  notes?: string;
  /** Release 页面地址，用于"前往下载" */
  url?: string;
  publishedAt?: string;
  message?: string;
}

declare global {
  /** 由 vite 注入的应用版本号 */
  const __APP_VERSION__: string;

  interface Window {
    fapiao?: {
      openInvoices: () => Promise<OpenedFile[]>;
      savePdf: (payload: {
        defaultName: string;
        data: Uint8Array;
        saveDir?: string;
        ask?: boolean;
      }) => Promise<SaveResult>;
      printPdf: (payload: {
        data: Uint8Array;
        defaultName?: string;
        saveDir?: string;
      }) => Promise<SaveResult>;
      /** 打印：逐页 PNG（A4 满版）交给主进程走系统打印对话框 */
      printPages: (payload: {
        pages: Uint8Array[];
        defaultName?: string;
      }) => Promise<SaveResult>;
      /** 订阅打印最终结果，返回取消订阅函数 */
      onPrintStatus: (cb: (status: PrintStatus) => void) => () => void;
      chooseFolder: () => Promise<ChooseFolderResult>;
      getPaths: () => Promise<{ downloads: string; documents: string }>;
      openFile: (filePath: string) => Promise<SaveResult>;
      /** 检查是否有新版本（读 GitHub 最新 Release） */
      checkUpdate: () => Promise<UpdateCheckResult>;
      /** 用系统浏览器打开链接 */
      openExternal: (url: string) => Promise<{ ok: boolean; message?: string }>;
      platform: string;
    };
  }
}

export {};
