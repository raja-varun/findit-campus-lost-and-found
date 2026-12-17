import express from 'express';
import { createAdminRouter } from './admin/routes.js';
import { createAuthRouter } from './auth/routes.js';
import { createClaimRouter } from './claims/routes.js';
import { ApiError, databaseUnavailable, handleApiError } from './http/errors.js';
import { DEFAULT_UPLOAD_DIRECTORY } from './items/images.js';
import { createItemRouter } from './items/routes.js';

export function createApp({
  isDatabaseReady = () => false,
  isDatabaseConnected = () => false,
  trustedOrigin = 'http://127.0.0.1:5173',
  secureCookies = false,
  uploadDirectory = DEFAULT_UPLOAD_DIRECTORY,
} = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/v1/health', (_request, response) => {
    response.set('Cache-Control', 'no-store').json({ data: { status: 'ok' } });
  });

  app.get('/api/v1/ready', async (_request, response) => {
    response.set('Cache-Control', 'no-store');
    if (await isDatabaseReady()) {
      response.json({ data: { status: 'ready' } });
      return;
    }
    throw databaseUnavailable();
  });

  app.use('/api/v1/auth', createAuthRouter({ trustedOrigin, secureCookies, isDatabaseConnected }));
  app.use('/api/v1/admin', createAdminRouter({ trustedOrigin, secureCookies, isDatabaseConnected, uploadDirectory }));
  app.use('/api/v1', createItemRouter({ trustedOrigin, secureCookies, isDatabaseConnected, uploadDirectory }));
  app.use('/api/v1', createClaimRouter({ trustedOrigin, secureCookies, isDatabaseConnected }));

  app.use(() => {
    throw new ApiError(404, 'NOT_FOUND', 'Route not found.');
  });
  app.use(handleApiError);

  return app;
}
