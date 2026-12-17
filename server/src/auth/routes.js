import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ApiError, databaseUnavailable, invalidInput } from '../http/errors.js';
import { User } from '../models/user.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { requireEmptyBody, requireJson, requireSameOrigin, validateCredentials } from './requests.js';
import { createSessionHandlers, requireRole } from './sessions.js';

function accountData({ _id, displayName, email, role }) {
  return { id: _id.toString(), displayName, email, role };
}

function authRateLimit(limit) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => { throw new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Try again later.'); },
  });
}

export function createAuthRouter({ trustedOrigin, secureCookies, isDatabaseConnected }) {
  const router = Router();
  const sameOrigin = requireSameOrigin(trustedOrigin);
  const json = express.json({ limit: '16kb', inflate: false });
  const { issueSession, clearSession, authenticate } = createSessionHandlers(secureCookies);

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  function requireDatabase(request, _response, next) {
    if (Object.keys(request.query).length) {
      throw invalidInput([{ field: 'query', message: 'This request does not take query parameters.' }]);
    }
    if (!isDatabaseConnected()) throw databaseUnavailable();
    next();
  }

  router.post('/register', sameOrigin, authRateLimit(10), requireDatabase, requireJson, json, async (request, response) => {
    const { displayName, email, password } = validateCredentials(request.body, { registration: true });
    const passwordHash = await hashPassword(password);

    try {
      const user = await User.create({ displayName, email, passwordHash });
      response.status(201).json({ data: accountData(user) });
    } catch (error) {
      if (error.code === 11000 && error.keyPattern?.email) {
        throw new ApiError(409, 'CONFLICT', 'An account already uses that email address.');
      }
      throw error;
    }
  });

  router.post('/login', sameOrigin, authRateLimit(20), requireDatabase, requireJson, json, async (request, response) => {
    const { email, password } = validateCredentials(request.body);
    const user = await User.findOne({ email }).select('+passwordHash').lean();
    const verified = await verifyPassword(password, user?.passwordHash);
    if (!user || !verified) throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');

    await issueSession(request, response, user._id);
    response.json({ data: accountData(user) });
  });

  router.post('/logout', sameOrigin, requireDatabase, async (request, response) => {
    requireEmptyBody(request);
    await clearSession(request, response);
    response.status(204).end();
  });

  router.get('/me', requireDatabase, authenticate, (request, response) => {
    response.json({ data: accountData(request.user) });
  });

  router.get('/admin-check', requireDatabase, authenticate, requireRole('admin'), (_request, response) => {
    response.status(204).end();
  });

  return router;
}
