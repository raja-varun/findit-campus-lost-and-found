import { useState } from 'react';
import { apiRequest, errorMessage, useResource } from './api.js';
import { LoadState } from './LoadState.jsx';
import { PotentialMatches } from './Matches.jsx';
import { canEdit, canMatch, canRecover, categories, formatDate, label, statusLabel, statuses } from './report-fields.js';

const initialFilters = { q: '', kind: '', category: '', location: '', from: '', to: '', status: 'open' };

function ReportCard({ item, owner }) {
  const href = `#/${owner ? 'my-reports' : 'items'}/${item.id}`;
  return (
    <article className="report-card">
      {item.image && <img className="card-image" src={item.image.url} alt={item.image.alt} loading="lazy" />}
      <div className="card-body">
        <div className="tag-row">
          <span className={`tag ${item.kind}`}>{label(item.kind)}</span>
          <span className="tag category">{label(item.category)}</span>
          {statusLabel(item) !== 'Open' && <span className="tag status-tag">{statusLabel(item)}</span>}
        </div>
        <h3><a href={href}>{item.title}</a></h3>
        <p className="card-description">{item.description}</p>
        <p className="card-meta"><span>{item.location}</span><time dateTime={item.occurredOn}>{formatDate(item.occurredOn)}</time></p>
      </div>
    </article>
  );
}

function Listing({ result, owner, setPage }) {
  if (!result.data) return <LoadState result={result} />;
  const { page, hasMore } = result.meta;
  return (
    <>
      {result.data.length ? (
        <div className="report-grid">{result.data.map((item) => <ReportCard key={item.id} item={item} owner={owner} />)}</div>
      ) : (
        <div className="empty panel">
          <h3>{owner ? 'No reports here yet' : 'No matching reports'}</h3>
          <p>{owner ? 'Create a report to track it here.' : 'Try a different keyword or clear some filters.'}</p>
          {owner && <a href="#/report/lost" className="button">Report an item</a>}
        </div>
      )}
      {(page > 1 || hasMore) && (
        <nav className="pagination" aria-label="Report pages">
          <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span aria-live="polite">Page {page}</span>
          <button className="secondary" disabled={!hasMore} onClick={() => setPage(page + 1)}>Next</button>
        </nav>
      )}
    </>
  );
}

export function BrowseReports({ search, setSearch }) {
  const [formKey, setFormKey] = useState(0);
  const parameters = new URLSearchParams(Object.entries(search).filter(([, value]) => value));
  const result = useResource(`/items?${parameters}`);

  function submit(event) {
    event.preventDefault();
    const filters = Object.fromEntries(new FormData(event.currentTarget));
    setSearch({ ...filters, q: filters.q.trim(), location: filters.location.trim(), page: 1 });
  }

  return (
    <>
      <section className="browse-hero">
        <div className="hero-copy">
          <h1>Campus lost<br className="hero-line" /> &amp; found</h1>
          <p>Find items reported on campus, or share a report to help return a missing belonging.</p>
          <div className="actions">
            <a href="#/report/lost" className="button hero-button">Report a lost item</a>
            <a href="#/report/found" className="button hero-secondary">Report a found item</a>
          </div>
        </div>
      </section>
      <form key={formKey} className="filters panel" role="search" aria-label="Filter reports" onSubmit={submit}>
        <div className="search-row">
          <label className="field grow">Search items<input name="q" type="search" minLength={2} maxLength={100}
            placeholder="Try “blue backpack” or “keys”" defaultValue={search.q} /></label>
          <button type="submit">Search reports</button>
        </div>
        <div className="filter-grid">
          <div className="field"><label htmlFor="filter-kind">Report type</label><select id="filter-kind" name="kind" defaultValue={search.kind}>
            <option value="">Lost and found</option><option value="lost">Lost</option><option value="found">Found</option>
          </select></div>
          <div className="field"><label htmlFor="filter-category">Category</label><select id="filter-category" name="category" defaultValue={search.category}>
            <option value="">All categories</option>{categories.map((entry) => <option key={entry} value={entry}>{label(entry)}</option>)}
          </select></div>
          <label className="field">Location<input name="location" placeholder="e.g. Library" minLength={2} maxLength={100} defaultValue={search.location} /></label>
          <div className="field"><label htmlFor="filter-status">Status</label><select id="filter-status" name="status" defaultValue={search.status || 'open'}>
            {Object.entries(statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select></div>
          <label className="field">From date<input name="from" type="date" defaultValue={search.from} /></label>
          <label className="field">To date<input name="to" type="date" defaultValue={search.to} /></label>
        </div>
        <button type="button" className="link-button" onClick={() => { setSearch({ ...initialFilters, page: 1 }); setFormKey(formKey + 1); }}>Clear filters</button>
      </form>
      <section aria-labelledby="browse-title" className="listing">
        <div className="section-heading"><h2 id="browse-title">Campus reports</h2>{result.data && <span>{result.data.length} shown</span>}</div>
        <Listing result={result} owner={false} setPage={(page) => setSearch({ ...search, page })} />
      </section>
    </>
  );
}

export function MyReports() {
  const [page, setPage] = useState(1);
  const result = useResource(`/me/items?page=${page}`);
  return (
    <section aria-labelledby="my-reports-title">
      <div className="section-heading page-heading">
        <div><h1 id="my-reports-title">My reports</h1><p>Manage the reports you’ve submitted.</p></div>
        <div className="actions"><a href="#/report/lost" className="button">Report lost</a><a href="#/report/found" className="button secondary">Report found</a></div>
      </div>
      <Listing result={result} owner setPage={setPage} />
    </section>
  );
}

export function ReportDetails({ id, owner, account, notice, onNotice }) {
  const path = `/items/${id}`;
  const result = useResource(`${owner ? '/me' : ''}${path}`);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const report = result.data;
  const openFound = report?.kind === 'found' && report.status === 'open';
  const publicOwnership = useResource(account && !owner && openFound ? `/me/items/${id}` : null);
  const canSubmit = !owner && openFound && (!account || publicOwnership.status === 404);

  async function update(recover) {
    setPending(true);
    setError('');
    try {
      await apiRequest(recover ? `${path}/recover` : path, { method: recover ? 'POST' : 'DELETE' });
      setConfirming(false);
      onNotice(recover ? 'Report marked as recovered.' : 'Report withdrawn.');
      result.retry();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <a className="back-link" href={owner ? '#/my-reports' : '#/'}>← {owner ? 'My reports' : 'Browse reports'}</a>
      {notice && <p className="success" role="status">{notice}</p>}
      {!report ? <LoadState result={result} /> : (
        <article className={`detail panel${report.image ? ' with-image' : ''}`}>
          {report.image && <img className="detail-image" src={report.image.url} alt={report.image.alt} />}
          <div className="detail-body">
            <div className="tag-row"><span className={`tag ${report.kind}`}>{label(report.kind)}</span><span className="tag category">{label(report.category)}</span><span className="tag status-tag">{statusLabel(report)}</span></div>
            <h1>{report.title}</h1>
            <dl className="metadata">
              <div><dt>Location</dt><dd>{report.location}</dd></div>
              <div><dt>Incident date</dt><dd><time dateTime={report.occurredOn}>{formatDate(report.occurredOn)}</time></dd></div>
            </dl>
            <h2>Description</h2><p className="detail-description">{report.description}</p>
            {report.recoveredAt && <p>Recovered {formatDate(report.recoveredAt)}</p>}
            {report.withdrawnAt && <p>Withdrawn {formatDate(report.withdrawnAt)}</p>}
            {owner && canMatch(report) && report.hasPendingClaims && <p className="workflow-hint">Review pending ownership claims before editing or withdrawing this report.</p>}
            {owner && <div className="actions">
              {canEdit(report) && !confirming && <><a className="button" href={`#/my-reports/${id}/edit`}>Edit report</a><button className="secondary" onClick={() => setConfirming(true)} disabled={pending}>Withdraw report</button></>}
              {canRecover(report) && !confirming && <button className="secondary" onClick={() => update(true)} disabled={pending}>Mark recovered</button>}
              {report.kind === 'found' && !confirming && <a className="button secondary" href={`#/my-reports/${id}/claims`}>Received claims</a>}
            </div>}
            {canSubmit && <a className="button" href={`#/claim-report/${id}`}>{account ? 'Submit an ownership claim' : 'Sign in to claim this item'}</a>}
            {confirming && <div className="confirmation">
              <p>Withdraw this report from public listings and remove its image?</p>
              <div className="actions"><button className="danger" onClick={() => update(false)} disabled={pending}>Confirm withdrawal</button><button className="secondary" onClick={() => setConfirming(false)} disabled={pending}>Cancel</button></div>
            </div>}
            {error && <p className="account-error" role="alert">{error}</p>}
          </div>
        </article>
      )}
      {owner && report && canMatch(report) && <PotentialMatches id={id} />}
    </>
  );
}
