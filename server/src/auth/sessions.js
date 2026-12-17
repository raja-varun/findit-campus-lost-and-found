import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from '../http/errors.js';
import { Session } from '../models/session.js';
import { User } from '../models/user.js';

const sessionLifetime = 24 * 60 * 60 * 1000;

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createSessionHandlers(secureCookies) {
  const name = secureCookies ? '__Host-findit_session' : 'findit_session';
  const options = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' };

  function readDigest(request) {
    const prefix = `${name}=`;
    const cookies = (request.get('cookie') ?? '').split(';').map((cookie) => cookie.trim());
    const matches = cookies.filter((cookie) => cookie.startsWith(prefix));
    const token = matches.length === 1 ? matches[0].slice(prefix.length) : '';
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : undefined;
  }

  async function issueSession(request, response, userId) {
    const token = randomBytes(32).toString('base64url');
    const session = { tokenDigest: digest(token), user: userId, expiresAt: new Date(Date.now() + sessionLifetime) };
    const previous = readDigest(request);
    const updated = previous && await Session.updateOne({ tokenDigest: previous }, { $set: session }, { runValidators: true });
    if (!updated?.matchedCount) await Session.create(session);
    response.cookie(name, token, { ...options, maxAge: sessionLifetime });
  }

  async function clearSession(request, response) {
    const tokenDigest = readDigest(request);
    if (tokenDigest) await Session.deleteOne({ tokenDigest });
    response.clearCookie(name, options);
  }

  async function authenticate(request, _response, next) {
    const tokenDigest = readDigest(request);
    const session = tokenDigest && await Session.findOne({ tokenDigest, expiresAt: { $gt: new Date() } }).select('user').lean();
    const user = session && await User.findById(session.user).select('displayName email role').lean();
    if (!user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    request.user = user;
    next();
  }

  return { issueSession, clearSession, authenticate };
}

export function requireRole(role) {
  return (request, _response, next) => {
    if (!request.user) throw new ApiError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
    if (request.user.role !== role) throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to do that.');
    next();
  };
}
