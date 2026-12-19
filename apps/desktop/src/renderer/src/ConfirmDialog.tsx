// A question the user must answer before something that cannot be undone. The safe answer
// has the focus.
import { useId, type ReactNode } from 'react';

export function ConfirmDialog({
  title,
  body,
  confirm,
  cancel,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: ReactNode;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();
  return (
    <div className="dialog-backdrop">
      <div
        className="dialog confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onCancel();
          // The shortcuts of the screen behind must not hear the keys of the dialog.
          event.stopPropagation();
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {body}
        <div className="form-actions">
          <button type="button" className="button primary" onClick={onConfirm}>
            {confirm}
          </button>
          <button type="button" className="button" autoFocus onClick={onCancel}>
            {cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
