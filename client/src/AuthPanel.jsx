import { useState } from 'react';
import { apiRequest, errorMessage } from './api.js';

export function AuthPanel({ account, onAccount, checking, sessionError }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError('');
    setNotice('');

    try {
      const { data: user } = await apiRequest(`/auth/${mode}`, { method: 'POST', body: fields });
      if (mode === 'register') {
        setEmail(user.email);
        setMode('login');
        setNotice('Account created. Sign in to continue.');
      } else {
        onAccount(user);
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
      await apiRequest('/auth/logout', { method: 'POST' });
      onAccount(null);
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
    <section className="panel account" aria-labelledby="account-title">
      <h1 id="account-title">{account ? 'Your account' : registering ? 'Create an account' : 'Sign in'}</h1>
      {!account && <p className="workflow-hint">Use your FindIt account to report items and manage ownership claims.</p>}
      <p className="account-notice" role="status">{checking ? 'Checking your session…' : notice}</p>
      <p className="account-error" role="alert">{error || sessionError}</p>
      {account ? (
        <>
          <p><strong>{account.displayName}</strong><br />{account.email}</p>
          <button type="button" onClick={logout} disabled={pending}>Sign out</button>
        </>
      ) : (
        <>
          <form key={mode} onSubmit={submit}>
              <fieldset disabled={pending || checking}>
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
          <button type="button" className="link-button" disabled={pending || checking} onClick={() => {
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
