import { useState } from 'react';
import { apiRequest, errorMessage, useResource } from './api.js';
import { LoadState } from './LoadState.jsx';
import { formatDate, label } from './report-fields.js';

function ClaimStatus({ status }) {
  return <span className={`tag claim-status ${status}`}>{label(status)}</span>;
}

function ClaimTabs({ received }) {
  return <nav className="claim-tabs" aria-label="Claim views">
    <a className="button secondary" href="#/claims" aria-current={received ? undefined : 'page'}>My claims</a>
    <a className="button secondary" href="#/claims/received" aria-current={received ? 'page' : undefined}>Received claims</a>
  </nav>;
}

export function ClaimsDashboard({ received = false, itemId }) {
  const [page, setPage] = useState(1);
  const path = itemId ? `/items/${itemId}/claims` : received ? '/me/received-claims' : '/me/claims';
  const result = useResource(`${path}?page=${page}`);
  return <section aria-labelledby="claims-title">
    {itemId && <a className="back-link" href={`#/my-reports/${itemId}`}>← View report</a>}
    <div className="section-heading page-heading"><div><h1 id="claims-title">{received ? 'Received claims' : 'My claims'}</h1>
      <p>{received ? 'Review ownership claims submitted for your found reports.' : 'Track claims you’ve submitted on found reports.'}</p></div></div>
    <ClaimTabs received={received} />
    {!result.data ? <LoadState result={result} subject="claims" /> : result.data.length ? <>
      <ul className="claim-list" aria-label="Ownership claims">
        {result.data.map((claim) => <li className="panel claim-row" key={claim.id}>
          <div><h2><a href={`#/claims/${claim.id}`}>{claim.report?.title ?? 'Unavailable report'}</a></h2>
            <p>{received && `${claim.claimantDisplayName} · `}Submitted {formatDate(claim.createdAt)}</p></div>
          <ClaimStatus status={claim.status} />
        </li>)}
      </ul>
      {(page > 1 || result.meta.hasMore) && <nav className="pagination" aria-label="Claim pages">
        <button className="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span aria-live="polite">Page {page}</span>
        <button className="secondary" disabled={!result.meta.hasMore} onClick={() => setPage(page + 1)}>Next</button>
      </nav>}
    </> : <p className="empty panel">{received ? 'No claims have been submitted for these reports.' : 'You haven’t submitted an ownership claim yet.'}</p>}
  </section>;
}

export function ClaimSubmission({ id, onSubmitted }) {
  const result = useResource(`/items/${id}`);
  const ownership = useResource(result.data?.kind === 'found' && result.data?.status === 'open' ? `/me/items/${id}` : null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const evidence = new FormData(event.currentTarget).get('evidence');
    setError('');
    setPending(true);
    try {
      const { data } = await apiRequest(`/items/${id}/claims`, { method: 'POST', body: { evidence } });
      onSubmitted(data.id);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return <>
    <a className="back-link" href={`#/items/${id}`}>← View report</a>
    <section className="panel claim-panel" aria-labelledby="submit-claim-title">
      <h1 id="submit-claim-title">Submit an ownership claim</h1>
      {!result.data ? <LoadState result={result} /> : <>
        <p className="workflow-hint">{result.data.title}</p>
        {result.data.kind !== 'found' || result.data.status !== 'open' ? <p role="status">This report isn’t accepting claims.</p>
          : ownership.loading ? <p role="status">Checking report access…</p>
            : ownership.data ? <p>You reported this item. <a href={`#/my-reports/${id}/claims`}>View received claims</a>.</p>
              : ownership.status === 404 ? <form onSubmit={submit}>
                <fieldset disabled={pending}>
                  <label className="field">Private ownership evidence<textarea name="evidence" required minLength={20} maxLength={1500} rows={7} aria-describedby="evidence-help" /></label>
                  <p className="workflow-hint" id="evidence-help">Describe a distinctive mark or detail that only the owner would know. Use 20–1500 characters and leave out passwords and contact details. Only you and the reporter can read this evidence.</p>
                  <button type="submit">{pending ? 'Submitting…' : 'Submit claim'}</button>
                </fieldset>
                {error && <p className="account-error" role="alert">{error}</p>}
              </form> : <LoadState result={ownership} />}
      </>}
    </section>
  </>;
}

export function ClaimDetails({ id, initialNotice }) {
  const result = useResource(`/claims/${id}`);
  const claim = result.data;
  const [decision, setDecision] = useState('');
  const [notice, setNotice] = useState(initialNotice);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function review(event) {
    event.preventDefault();
    const reviewNote = new FormData(event.currentTarget).get('reviewNote');
    setPending(true);
    setError('');
    try {
      await apiRequest(`/claims/${id}/decision`, { method: 'PATCH', body: { decision, reviewNote } });
      setNotice(`Claim ${decision}.`);
      setDecision('');
      result.retry();
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const reporter = claim?.viewerRole === 'reporter';
  const reportLink = claim?.report && (reporter ? `#/my-reports/${claim.itemId}` : `#/items/${claim.itemId}`);
  return <>
    <a className="back-link" href={reporter ? '#/claims/received' : '#/claims'}>← {reporter ? 'Received claims' : 'My claims'}</a>
    {notice && <p role="status" className="success">{notice}</p>}
    {!claim ? <LoadState result={result} subject="claim" /> : <article className="panel claim-panel">
      <div className="section-heading"><h1>Ownership claim</h1><ClaimStatus status={claim.status} /></div>
      <p className="workflow-hint">{reportLink ? <a href={reportLink}>{claim.report.title}</a> : 'Report unavailable'} · Submitted {formatDate(claim.createdAt)}{reporter && ` by ${claim.claimantDisplayName}`}</p>
      <section className="claim-evidence" aria-labelledby="evidence-title"><h2 id="evidence-title">Private evidence</h2><p>{claim.evidence}</p></section>
      {claim.reviewNote && <section className="claim-evidence" aria-labelledby="review-note-title"><h2 id="review-note-title">Private review note</h2><p>{claim.reviewNote}</p></section>}
      {claim.reviewedAt && <p className="workflow-hint">Reviewed {formatDate(claim.reviewedAt)}</p>}
      {claim.status === 'accepted' && claim.report?.status === 'claim_accepted' && (
        reporter ? <a className="button" href={reportLink}>Open report for recovery</a> : <p role="status">Your claim was accepted. The reporter can mark the item recovered after handoff.</p>
      )}
      {claim.status === 'accepted' && claim.report?.status === 'recovered' && <p role="status" className="success">Item recovered.</p>}
      {claim.canDecide && !decision && <div className="actions">
        <button type="button" onClick={() => setDecision('accepted')}>Accept claim</button>
        <button type="button" className="secondary" onClick={() => setDecision('rejected')}>Reject claim</button>
      </div>}
      {claim.canDecide && decision && <form className="confirmation claim-confirmation" onSubmit={review}>
        <fieldset disabled={pending}>
          <p>{decision === 'accepted' ? 'Accept this claim and reject the other pending claims?' : 'Reject this claim?'}</p>
          <label className="field">Private review note (optional)<textarea name="reviewNote" rows={3} maxLength={300} /></label>
          <div className="actions"><button type="submit">{decision === 'accepted' ? 'Confirm acceptance' : 'Confirm rejection'}</button>
            <button type="button" className="secondary" onClick={() => { setDecision(''); setError(''); }}>Cancel</button></div>
        </fieldset>
      </form>}
      {error && <p role="alert" className="account-error">{error}</p>}
    </article>}
  </>;
}
