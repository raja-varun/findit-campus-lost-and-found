import { useState } from 'react';
import { apiRequest, errorMessage, useResource } from './api.js';
import { LoadState } from './LoadState.jsx';
import { categories, formatDate, label, statusLabel, statuses } from './report-fields.js';

function Statistics({ result }) {
  if (!result.data) return <LoadState result={result} subject="moderation statistics" />;
  const { reports, actions } = result.data;
  return <dl className="admin-stats" aria-label="Moderation statistics">
    {[
      ['Total reports', reports.total, `${reports.withdrawn} withdrawn`],
      ['Visible reports', reports.visible, 'Available to the campus'],
      ['Hidden reports', reports.hidden, 'Excluded from public access'],
      ['Recorded actions', actions.total, `Hides ${actions.hide} · Restores ${actions.restore}`],
    ].map(([name, count, context]) => <div className="panel stat" key={name}>
      <dt>{name}</dt><dd><strong>{count}</strong><span>{context}</span></dd>
    </div>)}
  </dl>;
}

function PageControls({ result, setPage, label: name }) {
  const { page, hasMore } = result.meta;
  if (page === 1 && !hasMore) return null;
  return <nav className="pagination" aria-label={name}>
    <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
    <span aria-live="polite">Page {page}</span>
    <button className="secondary" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</button>
  </nav>;
}

function ReportRow({ item, updating, onAction, onHistory, onCancel, onSubmit }) {
  const hidden = item.visibility === 'hidden';
  const action = hidden ? 'Restore' : 'Hide';
  const status = statusLabel(item);
  return <li className="panel moderation-row">
    <div className="moderation-summary">
      <div>
        <div className="tag-row"><span className={`tag ${item.kind}`}>{label(item.kind)}</span><span className={`tag moderation-status ${status.toLowerCase()}`}>{status}</span></div>
        <h2>{item.title}</h2>
        <p>{label(item.category)} · {item.location} · {formatDate(item.occurredOn)}</p>
      </div>
      <div className="actions">
        {!item.withdrawnAt && !updating && <button type="button" className="secondary" aria-label={`${action} report: ${item.title}`} onClick={() => onAction(item)}>{action} report</button>}
        <button type="button" className="link-button" aria-label={`View history: ${item.title}`} onClick={() => onHistory(item)}>View history</button>
      </div>
    </div>
    {updating ? <form className="confirmation moderation-form" onSubmit={onSubmit}>
      <fieldset disabled={updating.pending}>
        <p>{hidden ? 'Restore public access to this report and its image.' : 'Remove this report and its image from public access. Pending claim reviews will pause.'}</p>
        <label className="field">Moderation reason<textarea name="reason" required rows={3} minLength={5} maxLength={300} aria-describedby={`reason-help-${item.id}`} autoFocus /></label>
        <p className="workflow-hint" id={`reason-help-${item.id}`}>Enter 5–300 characters. Leave private claim evidence and personal details out of the reason.</p>
        {updating.error && <p role="alert" className="account-error">{updating.error}</p>}
        <div className="actions"><button className={hidden ? undefined : 'danger'} type="submit">Confirm {action.toLowerCase()}</button>
          <button className="secondary" type="button" onClick={onCancel}>Cancel</button></div>
      </fieldset>
    </form> : <details className="moderation-details">
      <summary>Report details</summary>
      <p>{item.description}</p>
      {item.image && <img src={item.image.url} alt={item.image.alt} className="admin-image" loading="lazy" />}
      {item.moderation && <p className="workflow-hint">Latest action {item.moderation.action === 'hide' ? 'Hide' : 'Restore'} · {item.moderation.reason}</p>}
    </details>}
  </li>;
}

export function AdminDashboard() {
  const [view, setView] = useState('reports');
  const [filters, setFilters] = useState({ page: 1 });
  const [historyFilter, setHistoryFilter] = useState({ page: 1 });
  const [updating, setUpdating] = useState(null);
  const [notice, setNotice] = useState('');
  const stats = useResource('/admin/moderation/stats');
  const activeFilters = view === 'reports' ? filters : historyFilter;
  const parameters = new URLSearchParams(Object.entries(activeFilters).filter(([field, value]) => field !== 'title' && value));
  const path = view === 'reports' ? '/admin/items' : '/admin/moderation/history';
  const listing = useResource(`${path}?${parameters}`);

  function search(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setFilters({ ...fields, q: fields.q.trim(), page: 1 });
    listing.retry();
    setUpdating(null);
    setNotice('');
  }

  function history(item) {
    setHistoryFilter({ page: 1, ...(item && { itemId: item.id, title: item.title }) });
    setView('history');
    setUpdating(null);
    setNotice('');
  }

  async function submit(event) {
    event.preventDefault();
    const reason = new FormData(event.currentTarget).get('reason');
    const { item } = updating;
    const visibility = item.visibility === 'hidden' ? 'visible' : 'hidden';
    setUpdating({ item, pending: true, error: '' });
    try {
      await apiRequest(`/admin/items/${item.id}/visibility`, { method: 'PATCH', body: { visibility, reason } });
      setNotice(visibility === 'hidden' ? 'Report hidden.' : 'Report restored.');
      setUpdating(null);
      listing.retry();
      stats.retry();
    } catch (error) {
      setUpdating({ item, error: errorMessage(error) });
    }
  }

  return <section aria-labelledby="admin-title">
    <div className="admin-heading"><h1 id="admin-title">Report moderation</h1><p>Review campus reports and manage public visibility.</p></div>
    <Statistics result={stats} />
    <div className="claim-tabs" role="group" aria-label="Moderation views">
      <button type="button" className="secondary" aria-pressed={view === 'reports'} onClick={() => { setView('reports'); setUpdating(null); setNotice(''); }}>Reports</button>
      <button type="button" className="secondary" aria-pressed={view === 'history'} onClick={() => history()}>Moderation history</button>
    </div>
    {notice && <p className="success" role="status">{notice}</p>}
    {view === 'reports' ? <>
      <form className="panel moderation-filters" role="search" aria-label="Find reports to moderate" onSubmit={search}>
        <label className="field">Search reports<input type="search" name="q" minLength={2} maxLength={100} defaultValue={filters.q} placeholder="Title or description" /></label>
        <div className="field"><label htmlFor="admin-visibility">Visibility</label><select id="admin-visibility" name="visibility" defaultValue={filters.visibility}>
          <option value="">All visibility states</option><option value="visible">Visible</option><option value="hidden">Hidden</option><option value="withdrawn">Withdrawn</option>
        </select></div>
        <div className="field"><label htmlFor="admin-status">Status</label><select id="admin-status" name="status" defaultValue={filters.status}>
          <option value="">All statuses</option>{Object.entries(statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></div>
        <div className="field"><label htmlFor="admin-category">Category</label><select id="admin-category" name="category" defaultValue={filters.category}>
          <option value="">All categories</option>{categories.map((entry) => <option key={entry} value={entry}>{label(entry)}</option>)}
        </select></div>
        <button type="submit">Apply filters</button>
      </form>
      {!listing.data ? <LoadState result={listing} /> : listing.data.length ? <ul className="moderation-list" aria-label="Reports across FindIt">
        {listing.data.map((item) => <ReportRow key={item.id} item={item} updating={updating?.item.id === item.id ? updating : null}
          onAction={(item) => { setUpdating({ item }); setNotice(''); }} onHistory={history} onCancel={() => setUpdating(null)} onSubmit={submit} />)}
      </ul> : <p className="empty panel">No reports match these filters.</p>}
    </> : <>
      <div className="section-heading moderation-history-title"><h2>{historyFilter.title ? `History for ${historyFilter.title}` : 'Moderation history'}</h2>
        {historyFilter.itemId && <button type="button" className="secondary" onClick={() => history()}>Show all actions</button>}
      </div>
      {!listing.data ? <LoadState result={listing} subject="history" /> : listing.data.length ? <ol className="moderation-list" aria-label="Recorded moderation actions">
        {listing.data.map((entry) => <li className="panel history-row" key={entry.id}>
          <div className="section-heading"><span className={`tag moderation-status ${entry.action === 'hide' ? 'hidden' : 'restored'}`}>{entry.action === 'hide' ? 'Hidden' : 'Restored'}</span>
            <time dateTime={entry.createdAt}>{new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.createdAt))}</time></div>
          <p>{entry.reason}</p>
          <dl><div><dt>Report ID</dt><dd>{entry.itemId}</dd></div><div><dt>Administrator ID</dt><dd>{entry.actorId}</dd></div></dl>
        </li>)}
      </ol> : <p className="empty panel">No moderation actions recorded here.</p>}
    </>}
    {listing.meta && <PageControls result={listing} label={view === 'reports' ? 'Report pages' : 'History pages'} setPage={(page) => {
      if (view === 'reports') setFilters({ ...filters, page });
      else setHistoryFilter({ ...historyFilter, page });
      setUpdating(null);
    }} />}
  </section>;
}
