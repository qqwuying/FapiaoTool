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
      platform: string;
    };
  }
}

export {};
