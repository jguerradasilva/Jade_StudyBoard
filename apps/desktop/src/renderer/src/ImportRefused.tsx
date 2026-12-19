import { t } from './i18n';

const SHOWN_ISSUES = 20;

/** Why a file was not imported (F17): the whole file is refused, so nothing changed. */
export function ImportRefused({ issues, onClose }: { issues: string[]; onClose: () => void }) {
  if (issues.length === 0) return null;
  return (
    <div className="card inline-form notice warning" role="alert">
      <div>
        <p>{t().importRefused.lead}</p>
        <ul className="issue-list">
          {issues.slice(0, SHOWN_ISSUES).map((issue) => (
            <li key={issue}>{issue}</li>
          ))}
        </ul>
        {issues.length > SHOWN_ISSUES && (
          <p>{t().importRefused.more(issues.length - SHOWN_ISSUES)}</p>
        )}
      </div>
      <div className="form-actions">
        <button type="button" className="button small" onClick={onClose}>
          {t().common.close}
        </button>
      </div>
    </div>
  );
}
