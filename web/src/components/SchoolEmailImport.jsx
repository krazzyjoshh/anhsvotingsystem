import { useEffect,useState } from 'react';
import { api } from '../api';
import { PanelHeading } from './PageUI';
export default function SchoolEmailImport({ missingEmails, onImported, onBusyChange }) {
  const [csv, setCsv] = useState(''), [preview, setPreview] = useState(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  useEffect(()=>{onBusyChange?.(busy);},[busy,onBusyChange]);
  async function run(importing) {
    setBusy(true); setMessage('');
    try {
      const result = await api(`/admin/voters/school-emails/${importing ? 'import' : 'preview'}`, { method: 'POST', body: { csv } });
      if (importing) { setMessage(`${result.added} missing school email(s) completed. ${result.unchanged} unchanged.`); setPreview(null); setCsv(''); await onImported(); }
      else setPreview(result);
    } catch (error) { setPreview(null); setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <section className="card school-email-import"><PanelHeading title="Complete missing school emails" description="Match verified school emails to the voter roll." icon="people" />
    <div className="registration-email-count"><strong>{missingEmails ?? '—'}</strong><span>student(s) still need a school email</span></div>
    <p>Use a verified CSV with LRN,SchoolEmail columns. This only fills blank school emails for students already in the voter roll. Existing emails and published ballot records stay locked.</p>
    <a href="/school-email-template.csv" download>Download school email template</a>
    <label className="school-email-file">School email CSV<input type="file" accept=".csv,text/csv" disabled={busy} onChange={async event => {
      setPreview(null); setMessage(''); setCsv('');
      const file = event.target.files?.[0];
      if (file) { if (file.size > 4 * 1024 * 1024) setMessage('Choose a CSV smaller than 4 MB.'); else { try { setCsv(await file.text()); } catch { setMessage('The CSV could not be read.'); } } }
    }} /></label>
    {message && <p role="status">{message}</p>}
    {preview && <p role="status">{preview.added} blank email(s) will be completed; {preview.unchanged} already match. No data has been saved.</p>}
    <div className="row"><button className="ghost" disabled={busy || !csv} onClick={() => run(false)}>Preview school emails</button>
      <button disabled={busy || !preview?.added} onClick={() => run(true)}>{busy ? 'Checking...' : 'Import missing school emails'}</button></div>
  </section>;
}
