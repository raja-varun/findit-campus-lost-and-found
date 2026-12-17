import { useEffect, useState } from 'react';
import { useResource } from './api.js';
import { AdminDashboard } from './AdminDashboard.jsx';
import { AuthPanel } from './AuthPanel.jsx';
import { ReportForm } from './ReportForm.jsx';
import { ClaimDetails, ClaimSubmission, ClaimsDashboard } from './Claims.jsx';
import { BrowseReports, MyReports, ReportDetails } from './Reports.jsx';

function getRoute() {
  return window.location.hash.slice(1) || '/';
}

export function App() {
  const [route, setRoute] = useState(getRoute);
  const [search, setSearch] = useState({ status: 'open', page: 1 });
  const [accountChange, setAccountChange] = useState(undefined);
  const [notice, setNotice] = useState(null);
  const session = useResource('/auth/me');
  const account = accountChange === undefined ? session.data : accountChange;
  const checking = accountChange === undefined && session.loading;

  useEffect(() => {
    function navigate() {
      const destination = getRoute();
      setRoute(destination);
      setNotice((current) => current?.route === destination ? current : null);
      window.scrollTo(0, 0);
      document.getElementById('main-content').focus({ preventScroll: true });
    }
    function expired() { setAccountChange(null); }
    window.addEventListener('hashchange', navigate);
    window.addEventListener('findit:session-expired', expired);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('findit:session-expired', expired);
    };
  }, []);

  function save(id, message) {
    const destination = `/my-reports/${id}`;
    setNotice({ route: destination, message });
    window.location.hash = destination;
  }

  const privateRoute = route.startsWith('/my-reports') || route.startsWith('/report/') || route.startsWith('/claim') || route === '/admin';
  const report = /^\/(items|my-reports)\/([a-f\d]{24})$/i.exec(route);
  const edit = /^\/my-reports\/([a-f\d]{24})\/edit$/i.exec(route);
  const create = /^\/report\/(lost|found)$/.exec(route);
  const reportClaims = /^\/my-reports\/([a-f\d]{24})\/claims$/i.exec(route);
  const submitClaim = /^\/claim-report\/([a-f\d]{24})$/i.exec(route);
  const claim = /^\/claims\/([a-f\d]{24})$/i.exec(route);
  let screen;
  if (route === '/account' || (privateRoute && !account)) {
    screen = <AuthPanel account={account} onAccount={setAccountChange} checking={checking}
      sessionError={accountChange === undefined && session.status !== 401 ? session.error : ''} />;
  } else if (route === '/') {
    screen = <BrowseReports search={search} setSearch={setSearch} />;
  } else if (route === '/admin') {
    screen = account.role === 'admin' ? <AdminDashboard /> : <section className="panel empty"><h1>Administrator access required</h1><a href="#/">Browse reports</a></section>;
  } else if (route === '/my-reports') {
    screen = <MyReports />;
  } else if (route === '/claims' || route === '/claims/received' || reportClaims) {
    screen = <ClaimsDashboard key={route} received={route !== '/claims'} itemId={reportClaims?.[1]} />;
  } else if (submitClaim) {
    screen = <ClaimSubmission key={route} id={submitClaim[1]} onSubmitted={(id) => {
      const destination = `/claims/${id}`;
      setNotice({ route: destination, message: 'Claim submitted privately.' });
      window.location.hash = destination;
    }} />;
  } else if (claim) {
    screen = <ClaimDetails key={route} id={claim[1]} initialNotice={notice?.route === route ? notice.message : ''} />;
  } else if (report) {
    const owned = report[1] === 'my-reports';
    screen = <ReportDetails key={route} id={report[2]} owner={owned} account={account}
      notice={owned && notice?.route === route ? notice.message : undefined}
      onNotice={(message) => setNotice({ route, message })} />;
  } else if (edit || create) {
    screen = <ReportForm key={route} id={edit?.[1]} kind={create?.[1]} onSaved={save} />;
  } else {
    screen = <><h1>Page not found</h1><a href="#/">Browse reports</a></>;
  }

  return (
    <>
      <a className="skip-link" href="#main-content" onClick={(event) => {
        event.preventDefault();
        document.getElementById('main-content').focus();
      }}>Skip to content</a>
      <header className="site-header">
        <div className="header-inner">
          <a href="#/" className="brand"><span className="brand-mark" aria-hidden="true" /><span>Find<span className="brand-accent">It</span></span></a>
          <nav aria-label="Main navigation">
            <a href="#/" aria-current={route === '/' ? 'page' : undefined}>Browse</a>
            <a href="#/my-reports" aria-current={route.startsWith('/my-reports') ? 'page' : undefined}>My reports</a>
            <a href="#/claims" aria-current={route.startsWith('/claim') ? 'page' : undefined}>Claims</a>
            {account?.role === 'admin' && <a href="#/admin" aria-current={route === '/admin' ? 'page' : undefined}>Moderation</a>}
            <a className="account-link" href="#/account" aria-current={route === '/account' ? 'page' : undefined}>{account ? 'Account' : 'Sign in'}</a>
          </nav>
        </div>
      </header>
      <main className="page" id="main-content" tabIndex={-1}>{screen}</main>
    </>
  );
}
