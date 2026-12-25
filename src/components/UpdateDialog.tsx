import { plainNotes, type UpdateInfo } from '../core/update';

interface Props {
  info: UpdateInfo;
  onClose: () => void;
}

/** 新版本提醒：版本号 + 变更内容（取自 GitHub Release 说明）+ 前往下载 */
export function UpdateDialog({ info, onClose }: Props) {
  const notes = plainNotes(info.notes);

  const openDownload = async () => {
    const bridge = window.fapiao;
    if (bridge?.openExternal && info.url) {
      await bridge.openExternal(info.url);
    } else if (info.url) {
      window.open(info.url, '_blank');
    }
    onClose();
  };

  return (
    <div className="modal-backdrop update-backdrop" onMouseDown={onClose}>
      <div className="modal update-modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <b>发现新版本</b>
          <button className="modal-close" onClick={onClose} title="关闭">
            ×
          </button>
        </div>

        <div className="modal-body">
          <div className="update-versions">
            <span className="update-tag">v{info.latest}</span>
            <span className="update-current">当前 v{info.current}</span>
          </div>
          {info.name && <div className="update-title">{plainNotes(info.name)}</div>}

          <div className="update-notes">{notes || '该版本未填写更新说明。'}</div>
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            稍后再说
          </button>
          <button className="btn" onClick={openDownload}>
            前往下载
          </button>
        </div>
      </div>
    </div>
  );
}
