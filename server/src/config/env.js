import { demoUploads, localMongoUri } from './local-demo.js';

export function readConfig(env = process.env) {
  const port = env.PORT === undefined ? 4000 : Number(env.PORT);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const mongoUri = env.MONGODB_URI?.trim();
  if (mongoUri && !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
    throw new Error('MONGODB_URI must use a MongoDB URI scheme.');
  }

  const host = env.HOST?.trim() || '127.0.0.1';
  const trustedOrigin = env.APP_ORIGIN?.trim() || 'http://127.0.0.1:5173';
  const origin = URL.parse(trustedOrigin);
  if (!origin || origin.origin !== trustedOrigin || !['http:', 'https:'].includes(origin.protocol)) {
    throw new Error('APP_ORIGIN must be an HTTP(S) origin with no path, trailing slash, or credentials.');
  }
  const secureCookies = origin.protocol === 'https:';
  const loopback = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
  if (!secureCookies && (env.NODE_ENV === 'production' || !loopback.has(host) || !loopback.has(origin.hostname))) {
    throw new Error('Authentication requires an HTTPS APP_ORIGIN outside local loopback development.');
  }

  if (env.FINDIT_DEMO === '1') {
    if (!loopback.has(host) || !loopback.has(origin.hostname)) throw new Error('Demo mode requires loopback HTTP or HTTPS.');
    return { host, port, trustedOrigin, secureCookies, mongoUri: localMongoUri(mongoUri, env, 'findit_demo'), uploadDirectory: demoUploads };
  }
  return { host, port, mongoUri, trustedOrigin, secureCookies };
}
