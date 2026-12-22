import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { copyText, shortDate } from './adminApi';
import { manualEmail } from '../../lib/manualEmail';
import { readSpreadsheet, rowsToText } from '../../lib/readSpreadsheet';

const blank = { name: '', email: '', phone: '', emailOptIn: true, smsOptIn: false };

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function MailingListPanel({ request }) {
  const [subscribers, setSubscribers] = useState([]);
  const [form, setForm] = useState(blank);
  const [importText, setImportText] = useState('');
  const [importSms, setImportSms] = useState(false);
  const [importFile, setImportFile] = useState('');
  const [search, setSearch] = useState('');
  const [showUnsubscribed, setShowUnsubscribed] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      setSubscribers((await request('/mailing-list')).subscribers || []);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const active = subscribers.filter((entry) => entry.status !== 'Unsubscribed');
  const emailList = active.filter((entry) => entry.emailOptIn && entry.email).map((entry) => entry.email);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return subscribers
      .filter((entry) => showUnsubscribed || entry.status !== 'Unsubscribed')
      .filter((entry) => !query || [entry.name, entry.email, entry.phone, entry.source].join(' ').toLowerCase().includes(query));
  }, [subscribers, search, showUnsubscribed]);

  const run = async (fn) => {
    setError('');
    setNote('');
    try {
      await fn();
    } catch (runError) {
      setError(runError.message);
    }
  };

  const add = (event) => {
    event.preventDefault();
    run(async () => {
      await request('/mailing-list', { method: 'POST', body: form });
      setForm(blank);
      await load();
      setNote('Added.');
    });
  };

  // A spreadsheet's rows go into the box so they can be checked before importing.
  const pickSheet = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      const text = rowsToText(await readSpreadsheet(file));
      if (!text) throw new Error('That sheet looks empty.');
      setImportText(text);
      setImportFile(file.name);
      setNote(`Loaded ${text.split('\n').length} rows from ${file.name}. Check them, then press Import.`);
    } catch (sheetError) {
      setError(sheetError.message);
    }
  };

  const importRows = () =>
    run(async () => {
      const result = await request('/mailing-list/import', { method: 'POST', body: { text: importText, smsOptIn: importSms, source: importFile ? `Sheet: ${importFile}`.slice(0, 80) : 'Sheet' } });
      setImportFile('');
      setImportText('');
      await load();
      setNote(`Added ${result.added}. Skipped ${result.skipped} (already on the list or missing contact details).`);
    });

  const update = (entry, changes) =>
    run(async () => {
      const { subscriber } = await request(`/mailing-list/${entry._id}`, { method: 'PATCH', body: changes });
      setSubscribers((current) => current.map((item) => (item._id === subscriber._id ? subscriber : item)));
    });

  const remove = (entry) =>
    run(async () => {
      if (!window.confirm(`Remove ${entry.email || entry.phone} from the list completely?`)) return;
      await request(`/mailing-list/${entry._id}`, { method: 'DELETE' });
      setSubscribers((current) => current.filter((item) => item._id !== entry._id));
    });

  const exportCsv = () => {
    const rows = [['Name', 'Email', 'Phone', 'Email OK', 'Texts OK', 'Status', 'Source', 'Added']].concat(
      subscribers.map((entry) => [entry.name, entry.email, entry.phone, entry.emailOptIn ? 'Yes' : 'No', entry.smsOptIn ? 'Yes' : 'No', entry.status, entry.source, entry.createdAt])
    );
    const blob = new Blob([rows.map((row) => row.map(csvCell).join(',')).join('\n')], { type: 'text/csv' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'steel-barrel-mailing-list.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <div className="admin-grid-two admin-grid-wide-right">
      <div>
        <form className="admin-card admin-form-card" onSubmit={add}>
          <h2>Add someone</h2>
          <label>
            Name
            <input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label>
            Email
            <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </label>
          <label>
            Phone
            <input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
          </label>
          <label className="admin-inline-check">
            <input type="checkbox" checked={form.emailOptIn} onChange={(event) => setForm({ ...form, emailOptIn: event.target.checked })} /> Agreed to emails
          </label>
          <label className="admin-inline-check">
            <input type="checkbox" checked={form.smsOptIn} onChange={(event) => setForm({ ...form, smsOptIn: event.target.checked })} /> Agreed to texts
          </label>
          <button type="submit" className="button button-primary">
            Add to List
          </button>
        </form>
        <div className="admin-card admin-form-card">
          <h2>Add From a Sheet</h2>
          <p className="admin-muted">Choose a spreadsheet (Excel .xlsx or .csv), or paste one person per line: name, email, phone. Check the rows below, then import.</p>
          <label className="admin-button mailing-sheet-pick">
            {importFile ? `Loaded ${importFile}. Choose another…` : 'Choose a spreadsheet…'}
            <input type="file" accept=".xlsx,.csv,.tsv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={pickSheet} hidden />
          </label>
          <textarea rows={6} value={importText} onChange={(event) => setImportText(event.target.value)} aria-label="People to add, one per line" placeholder={'Jane Smith, jane@example.com, 406-555-0100'} />
          <label className="admin-inline-check">
            <input type="checkbox" checked={importSms} onChange={(event) => setImportSms(event.target.checked)} /> They agreed to texts too (only if the sheet had a text consent line they signed)
          </label>
          <button type="button" className="button button-primary" disabled={!importText.trim()} onClick={importRows}>
            Import
          </button>
        </div>
      </div>
      <div className="admin-card">
        <div className="admin-panel-head">
          <h2>Mailing list</h2>
          <span className="admin-muted">
            {active.length} subscribed · {emailList.length} by email · {active.filter((entry) => entry.smsOptIn).length} by text
          </span>
        </div>
        <div className="admin-actions">
          <a className="admin-button admin-button-primary" href={`mailto:?bcc=${encodeURIComponent(emailList.join(','))}&subject=${encodeURIComponent('News from Steel Barrel Creamery')}&body=${encodeURIComponent(manualEmail())}`}>
            Email everyone
          </a>
          <button type="button" className="admin-button" onClick={async () => setNote((await copyText(emailList.join(', '))) ? `Copied ${emailList.length} emails.` : 'Could not copy.')}>
            Copy emails
          </button>
          <button type="button" className="admin-button" onClick={exportCsv}>
            Download spreadsheet
          </button>
        </div>
        <p className="admin-muted">
          "Email everyone" puts the list in BCC so people don't see each other's addresses. People who ticked a marketing box at checkout are added automatically.
        </p>
        <input className="admin-search" type="search" aria-label="Search the mailing list" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <label className="admin-inline-check">
          <input type="checkbox" checked={showUnsubscribed} onChange={(event) => setShowUnsubscribed(event.target.checked)} /> Show unsubscribed
        </label>
        <div className="admin-rows">
          {visible.map((entry) => (
            <article key={entry._id} className={`admin-row admin-row-static${entry.status === 'Unsubscribed' ? ' is-muted' : ''}`}>
              <span className="admin-row-main">
                <strong>{entry.name || entry.email || entry.phone}</strong>
                <span>{[entry.email, entry.phone].filter(Boolean).join(' · ')}</span>
                <span className="admin-muted">
                  {entry.source} · {shortDate(entry.createdAt)}
                </span>
              </span>
              <span className="admin-row-side">
                <label className="admin-inline-check">
                  <input type="checkbox" checked={Boolean(entry.emailOptIn)} disabled={!entry.email} onChange={(event) => update(entry, { emailOptIn: event.target.checked })} /> Email
                </label>
                <label className="admin-inline-check">
                  <input type="checkbox" checked={Boolean(entry.smsOptIn)} disabled={!entry.phone} onChange={(event) => update(entry, { smsOptIn: event.target.checked })} /> Text
                </label>
                <button type="button" className="admin-link-button" onClick={() => update(entry, { status: entry.status === 'Unsubscribed' ? 'Subscribed' : 'Unsubscribed' })}>
                  {entry.status === 'Unsubscribed' ? 'Resubscribe' : 'Unsubscribe'}
                </button>
                <button type="button" className="admin-link-button" onClick={() => remove(entry)}>
                  Remove
                </button>
              </span>
            </article>
          ))}
        </div>
        {note ? <p className="admin-success">{note}</p> : null}
        {error ? <p className="account-error">{error}</p> : null}
      </div>
    </div>
  );
}

export default MailingListPanel;
