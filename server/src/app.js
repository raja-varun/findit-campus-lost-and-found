import express from 'express';

export function createApp({ isDatabaseReady = () => false } = {}) {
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
    response.status(503).json({
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is unavailable.' },
    });
  });

  app.use((_request, response) => {
    response.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    response.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  });

  return app;
}
