import { useEffect, useState } from 'react';

async function sendAuthRequest(path, { body, ...options } = {}) {
  const response = await fetch(`/api/v1/auth/${path}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(15_000),
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (response.status === 204) return;

  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(payload.error?.details?.[0]?.message || payload.error?.message);
    error.status = response.status;
    throw error;
  }
  return payload.data;
}

function errorMessage(error) {
  return error.status && error.message ? error.message : 'Could not reach FindIt. Try again shortly.';
}

export function AuthPanel() {
  const [account, setAccount] = useState(null);
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('Checking your session…');

  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]);

    async function restoreSession() {
      try {
        const user = await sendAuthRequest('me', { signal });
        if (!request.signal.aborted) setAccount(user);
      } catch (error) {
        if (!request.signal.aborted && error.status !== 401) setError(errorMessage(error));
      } finally {
        if (!request.signal.aborted) {
          setNotice('');
          setPending(false);
        }
      }
    }

    void restoreSession();
    return () => request.abort();
  }, []);

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError('');
    setNotice('');

    try {
      const user = await sendAuthRequest(mode, { method: 'POST', body: fields });
      if (mode === 'register') {
        setEmail(user.email);
        setMode('login');
        setNotice('Account created. Sign in to continue.');
      } else {
        setAccount(user);
      }
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function logout() {
    setPending(true);
    setError('');
    setNotice('');
    try {
      await sendAuthRequest('logout', { method: 'POST' });
      setAccount(null);
      setEmail('');
      setNotice('You are signed out.');
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const registering = mode === 'register';
  return (
    <section className="account" aria-labelledby="account-title">
      <h2 id="account-title">{account ? 'Your account' : registering ? 'Create an account' : 'Sign in'}</h2>
      <p className="account-notice" role="status">{notice}</p>
      <p className="account-error" role="alert">{error}</p>
      {account ? (
        <>
          <p><strong>{account.displayName}</strong><br />{account.email}</p>
          <button type="button" onClick={logout} disabled={pending}>Sign out</button>
        </>
      ) : (
        <>
          <form key={mode} onSubmit={submit}>
            <fieldset disabled={pending}>
              {registering && (
                <label>
                  Display name
                  <input name="displayName" autoComplete="name" required minLength={2} maxLength={80} />
                </label>
              )}
              <label>
                Email address
                <input name="email" type="email" autoComplete="username" required maxLength={254}
                  value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label>
                Password
                <input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'}
                  required aria-describedby={registering ? 'password-help' : undefined} />
              </label>
              {registering && <small id="password-help">Use 12 to 128 characters.</small>}
              <button type="submit">{registering ? 'Create account' : 'Sign in'}</button>
            </fieldset>
          </form>
          <button type="button" className="mode-button" disabled={pending} onClick={() => {
            setMode(registering ? 'login' : 'register');
            setError('');
            setNotice('');
          }}>
            {registering ? 'Back to sign in' : 'Create an account'}
          </button>
        </>
      )}
    </section>
  );
}
