import { useEffect, useState } from 'react';
import { AuthPanel } from './AuthPanel.jsx';

export function App() {
  const [apiStatus, setApiStatus] = useState('Checking connection…');

  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);
    let retryTimer;

    async function checkApi() {
      try {
        const response = await fetch('/api/v1/health', { signal });
        if (response.ok && (await response.json()).data?.status === 'ok') {
          if (!request.signal.aborted) setApiStatus('Online');
          return;
        }
      } catch {
        // Vite can accept requests while Express is still starting.
      }

      if (request.signal.aborted) return;
      if (signal.aborted) setApiStatus('Unavailable');
      else retryTimer = setTimeout(checkApi, 500);
    }

    void checkApi();
    return () => {
      request.abort();
      clearTimeout(retryTimer);
    };
  }, []);

  return (
    <>
      <header className="site-header"><span>FindIt</span></header>
      <main className="page">
        <section className="intro" aria-labelledby="page-title">
          <h1 id="page-title">Campus lost &amp; found</h1>
          <p>FindIt is being built to help students return lost belongings on campus.</p>
          <p className="status" role="status"><strong>API</strong> {apiStatus}</p>
        </section>
        <AuthPanel />
      </main>
    </>
  );
}
