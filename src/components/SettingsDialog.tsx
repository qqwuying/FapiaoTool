import { useState } from 'react';
import { THEME_LABEL, type AppSettings, type ThemeMode } from '../core/settings';

interface Props {
  settings: AppSettings;
  onChange: (patch: Partial<AppSettings>) => void;
  onClose: () => void;
  version: string;
  /** 手动检查更新 */
  onCheckUpdate: () => void;
  /** 检查状态，用于在面板上回显结果 */
  checkStatus: 'idle' | 'checking' | 'latest' | 'error';
  checkMessage?: string;
}

export function SettingsDialog({
  settings,
  onChange,
  onClose,
  version,
  onCheckUpdate,
  checkStatus,
  checkMessage,
}: Props) {
  const [picking, setPicking] = useState(false);

  const pickFolder = async () => {
    const bridge = window.fapiao;
    if (!bridge) return;
    setPicking(true);
    try {
      const res = await bridge.chooseFolder();
      if (res.ok && res.path) onChange({ saveDir: res.path });
    } finally {
      setPicking(false);
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>设置</b>
          <button className="modal-close" onClick={onClose} title="关闭">
            ×
          </button>
        </div>

        <div className="modal-body">
          <section className="group">
            <h4>外观</h4>
            <div className="seg seg-wide">
              {(Object.keys(THEME_LABEL) as ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  className={settings.theme === mode ? 'on' : ''}
                  onClick={() => onChange({ theme: mode })}
                >
                  {THEME_LABEL[mode]}
                </button>
              ))}
            </div>
          </section>

          <section className="group">
            <h4>更新</h4>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.updateCheck}
                onChange={(e) => onChange({ updateCheck: e.target.checked })}
              />
              <span>启动时检查新版本并提醒</span>
            </label>
            <div className="dir-row">
              <div className="dir-text">当前版本 {version}</div>
              <button
                className="btn ghost small"
                onClick={onCheckUpdate}
                disabled={checkStatus === 'checking'}
              >
                {checkStatus === 'checking' ? '检查中…' : '检查更新'}
              </button>
            </div>
            {checkStatus === 'latest' && <div className="hint-line ok">已是最新版本</div>}
            {checkStatus === 'error' && (
              <div className="hint-line warn">检查失败：{checkMessage || '网络不可用'}</div>
            )}
          </section>

          <section className="group">
            <h4>输出</h4>
            <div className="dir-row">
              <div className="dir-text" title={settings.saveDir || '系统"下载"目录'}>
                {settings.saveDir || '默认：系统"下载"目录'}
              </div>
              <button className="btn ghost small" onClick={pickFolder} disabled={picking}>
                {picking ? '选择中…' : '选择'}
              </button>
              {settings.saveDir && (
                <button className="btn ghost small" onClick={() => onChange({ saveDir: '' })}>
                  重置
                </button>
              )}
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={settings.openAfterExport}
                onChange={(e) => onChange({ openAfterExport: e.target.checked })}
              />
              <span>导出成功后提示打开文件</span>
            </label>
            <div className="hint-line">
              导出时会弹窗确认文件名与目录，默认用上面的位置。
            </div>
          </section>

          <section className="group">
            <h4>缩放</h4>
            <div className="hint-line">下次启动沿用上次选择的全局缩放比例（当前 {settings.lastScale}%）。</div>
          </section>

          <section className="group">
            <h4>关于</h4>
            <div className="about-row">
              <span className="about-logo">票</span>
              <div>
                <b>FapiaoTool</b>
                <div className="hint-line">版本 {version}</div>
              </div>
            </div>
            <div className="about-note">
              发票裁切拼版与 A4 排版打印工具，供个人报销整理使用。
              <br />
              作者 <b>Ljw</b> · 版权所有 © {new Date().getFullYear()} Ljw
            </div>
            <div className="about-note about-legal">
              <b>开源许可</b>
              <br />
              本软件基于 <b>MIT License</b> 开源发布，可自由使用、修改与分发，请保留版权与许可声明。
            </div>
            <div className="about-note about-legal">
              <b>免责声明</b>
              <br />
              本软件仅对 PDF 页面进行裁切、缩放与排版，不修改、不伪造任何票据内容。
              使用者应自行确保所处理票据的真实性与合法性，因使用本软件产生的一切后果由使用者自行承担。
              为安装或运行本软件而放行未签名应用、关闭系统安全防护功能所产生的安全风险，亦由使用者自行承担。
              作者不提供商业支持或技术担保。
            </div>
          </section>
        </div>

        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
