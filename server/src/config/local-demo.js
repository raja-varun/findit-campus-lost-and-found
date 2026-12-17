import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const demoDirectory = fileURLToPath(new URL('../../../.local/demo/', import.meta.url));
export const demoUploads = join(demoDirectory, 'uploads');

export function localMongoUri(raw, env, database) {
  const url = raw && URL.parse(raw);
  if (env.NODE_ENV === 'production' || !url || url.protocol !== 'mongodb:'
      || !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.username || url.password
      || !/^\/[A-Za-z\d_-]+$/.test(url.pathname)) {
    throw new Error('Use a non-production, credential-free loopback MongoDB URI naming a local database.');
  }
  if (database) url.pathname = `/${database}`;
  url.searchParams.set('directConnection', 'true');
  return url.toString();
}
