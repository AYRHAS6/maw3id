import { useRef, useState } from 'react';
import { ImageUp, Trash2 } from 'lucide-react';
import { useT } from '../i18n';
import { LogoFileError, logoFromFile } from '../shared/logo-image';

/** The organization's logo: preview, import from the computer, removal. Stored with the form's save. */
export function LogoField({ name, value, disabled, onChange }: { name: string; value: string; disabled: boolean; onChange: (logo: string) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<LogoFileError['reason'] | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setProblem(null);
    try { onChange(await logoFromFile(file)); }
    catch (failure) { setProblem(failure instanceof LogoFileError ? failure.reason : 'unreadable'); }
  }

  return <div className="logo-field">
    {value
      ? <img className="org-mark large" src={value} alt={t('org.workspace.logoPreview')} referrerPolicy="no-referrer" data-testid="logo-preview" />
      : <span className="org-mark large" aria-hidden="true">{name.slice(0, 2).toUpperCase()}</span>}
    <div className="logo-field-body">
      <b>{t('org.workspace.logo')}</b>
      <small id="logo-hint">{t('org.workspace.logoHint')}</small>
      <div className="button-row">
        <button type="button" className="btn-light" disabled={disabled} aria-describedby="logo-hint" onClick={() => input.current?.click()}>
          <ImageUp size={16} /> {t(value ? 'org.workspace.logoReplace' : 'org.workspace.logoImport')}</button>
        {value && <button type="button" className="outline-action" disabled={disabled} onClick={() => { setProblem(null); onChange(''); }}>
          <Trash2 size={15} /> {t('org.workspace.logoRemove')}</button>}
      </div>
      {problem && <p role="alert">{t(problem === 'tooLarge' ? 'org.workspace.logoTooLarge' : 'org.workspace.logoUnreadable')}</p>}
      <input ref={input} type="file" accept="image/*" hidden disabled={disabled} data-testid="logo-file"
        onChange={event => { void pick(event.target.files?.[0]); event.target.value = ''; }} />
    </div>
  </div>;
}
