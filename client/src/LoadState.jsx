export function LoadState({ result, subject = 'reports' }) {
  if (result.loading) return <p role="status" className="feedback">Loading {subject}…</p>;
  if (result.error) return (
    <div className="feedback panel">
      <p role="alert">{result.error}</p>
      {result.status === 401 ? <a href="#/account">Sign in</a> : <button className="secondary" onClick={result.retry}>Try again</button>}
    </div>
  );
  return null;
}
