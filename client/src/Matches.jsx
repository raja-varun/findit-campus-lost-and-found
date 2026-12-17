import { useResource } from './api.js';
import { LoadState } from './LoadState.jsx';
import { formatDate, label } from './report-fields.js';

const signalLabels = { category: 'Same category', title: 'Shared title words', location: 'Same location', date: 'Within seven days' };

function explain(score, signals) {
  const location = signals.includes('location') ? 20 : 0;
  const date = signals.includes('date') ? 10 : 0;
  const points = { category: 40, location, date, title: score - 40 - location - date };
  return signals.map((signal) => `${signalLabels[signal]} +${points[signal]}`);
}

export function PotentialMatches({ id }) {
  const result = useResource(`/items/${id}/matches`);
  return (
    <section className="listing workflow-section" aria-labelledby="matches-title">
      <div className="section-heading"><div><h2 id="matches-title">Potential matches</h2>
        <p className="workflow-hint">Scores measure report similarity. Ownership is verified separately through private claims.</p></div>
        <button type="button" className="secondary" onClick={result.retry}>Refresh matches</button></div>
      {!result.data ? <LoadState result={result} subject="matches" /> : result.data.length ? (
        <div className="report-grid">
          {result.data.map(({ item, score, signals }) => (
            <article key={item.id} className="report-card match-card">
              {item.image && <img className="card-image" src={item.image.url} alt={item.image.alt} loading="lazy" />}
              <div className="card-body">
                <div className="match-meta"><span className={`tag ${item.kind}`}>{label(item.kind)}</span><span className="score">{score} / 100 similarity</span></div>
                <h3><a href={`#/items/${item.id}`}>{item.title}</a></h3>
                <p className="workflow-hint">{item.location} · {formatDate(item.occurredOn)}</p>
                <ul className="signal-list" aria-label="Score factors">{explain(score, signals).map((entry) => <li key={entry}>{entry}</li>)}</ul>
              </div>
            </article>
          ))}
        </div>
      ) : <p className="empty panel">No potential matches yet. Check back as new reports are added.</p>}
    </section>
  );
}
