import { useState } from 'react';

interface Props {
  defaultName: string;
  defaultDir: string;
  onCancel: () => void;
  onConfirm: (payload: { dir: string; name: string; remember: boolean }) => void;
}

/** 导出弹窗：默认指向下载目录，可改目录、改文件名，并记住所选目录 */
export function ExportDialog({ defaultName, defaultDir, onCancel, onConfirm }: Props) {
  const [name, setName] = useState(defaultName);
  const [dir, setDir] = useState(defaultDir);
  const [remember, setRemember] = useState(false);
  const [picking, setPicking] = useState(false);

  const pickDir = async () => {
    const bridge = window.fapiao;
    if (!bridge) return;
    setPicking(true);
    try {
      const res = await bridge.chooseFolder();
      if (res.ok && res.path) setDir(res.path);
    } finally {
      setPicking(false);
    }
  };

  const fileName = name.trim().toLowerCase().endsWith('.pdf') ? name.trim() : `${name.trim()}.pdf`;
  const displayName = fileName || defaultName;
  const sep = window.fapiao?.platform === 'win32' ? '\\' : '/';

  return (
    <div className="modal-backdrop" onMouseDown={onCancel}>
      <div className="modal modal-wide" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>导出 PDF</b>
          <button className="modal-close" onClick={onCancel} title="关闭">
            ×
          </button>
        </div>

        <div className="modal-body">
          <section className="group">
            <h4>文件名</h4>
            <input
              className="text-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              spellCheck={false}
              autoFocus
            />
          </section>

          <section className="group">
            <h4>保存位置</h4>
            <div className="dir-row">
              <div className="dir-text" title={dir}>
                {dir}
              </div>
              <button className="btn ghost small" onClick={pickDir} disabled={picking}>
                {picking ? '选择中…' : '更改'}
              </button>
            </div>
            <div className="hint-line">
              将保存为：{dir}
              {sep}
              {displayName}
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>以后都默认保存到这个目录</span>
            </label>
          </section>
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onCancel}>
            取消
          </button>
          <button
            className="btn"
            disabled={!name.trim()}
            onClick={() => onConfirm({ dir, name: displayName, remember })}
          >
            导出
          </button>
        </div>
      </div>
    </div>
  );
}
