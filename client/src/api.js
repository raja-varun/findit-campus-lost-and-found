import { useEffect, useState } from 'react';

export async function apiRequest(path, { body, signal = AbortSignal.timeout(20_000), ...options } = {}) {
  const multipart = body instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    signal,
    ...(body !== undefined && {
      headers: multipart ? undefined : { 'Content-Type': 'application/json' },
      body: multipart ? body : JSON.stringify(body),
    }),
  });
  if (response.status === 204) return;

  const payload = await response.json();
  if (!response.ok) {
    const details = payload.error?.details;
    const error = new Error(details?.map(({ field, message }) => `${field}: ${message}`).join(' ') || payload.error?.message);
    error.status = response.status;
    error.code = payload.error?.code;
    if (error.code === 'UNAUTHENTICATED' && path !== '/auth/me') window.dispatchEvent(new Event('findit:session-expired'));
    throw error;
  }
  return payload;
}

export function errorMessage(error) {
  if (error.code === 'UNAUTHENTICATED') return 'Please sign in to continue.';
  return error.status && error.message ? error.message : 'Could not reach FindIt. Try again shortly.';
}

export function useResource(path) {
  const [result, setResult] = useState({});
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    apiRequest(path, { signal }).then((value) => {
      if (!controller.signal.aborted) setResult({ path, attempt, ...value });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({ path, attempt, error: errorMessage(error), status: error.status });
    });
    return () => controller.abort();
  }, [path, attempt]);

  const retry = () => setAttempt((current) => current + 1);
  return result.path === path && result.attempt === attempt ? { ...result, retry } : { loading: Boolean(path), retry };
}
