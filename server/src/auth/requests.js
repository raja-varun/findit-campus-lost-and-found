import { isValidEmail } from '../models/user.js';
import { ApiError, invalidInput } from '../http/errors.js';

export function validateCredentials(body, { registration = false } = {}) {
  const fields = registration ? ['displayName', 'email', 'password'] : ['email', 'password'];
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw invalidInput([{ field: 'body', message: 'Enter a JSON object.' }]);
  }

  const details = [];
  if (Object.keys(body).some((key) => !fields.includes(key))) {
    details.push({ field: 'body', message: 'Only the documented fields are allowed.' });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) details.push({ field: 'email', message: 'Enter a valid email address.' });

  const password = typeof body.password === 'string' ? body.password : '';
  const passwordLength = [...password].length;
  const minimumLength = registration ? 12 : 1;
  if (!password.isWellFormed() || passwordLength < minimumLength || passwordLength > 128
      || (registration && !password.trim())) {
    details.push({ field: 'password', message: `Enter a password with ${minimumLength}–128 characters.` });
  }

  const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
  if (registration && (!displayName.isWellFormed() || displayName.length < 2 || displayName.length > 80)) {
    details.push({ field: 'displayName', message: 'Enter a display name with 2–80 characters.' });
  }

  if (details.length) throw invalidInput(details);
  return registration ? { displayName, email, password } : { email, password };
}

export function requireJson(request, _response, next) {
  if (!request.is('application/json')) {
    throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json for this request.');
  }
  next();
}

export function requireEmptyBody(request) {
  const length = request.get('content-length');
  if ((length && length !== '0') || request.get('transfer-encoding')) {
    throw invalidInput([{ field: 'body', message: 'This request does not take a body.' }]);
  }
}

export function requireSameOrigin(trustedOrigin) {
  return (request, _response, next) => {
    let sourceOrigin = request.get('origin');
    if (sourceOrigin === undefined) {
      const referer = request.get('referer');
      sourceOrigin = referer ? URL.parse(referer)?.origin : undefined;
    }
    if (sourceOrigin !== trustedOrigin || request.get('sec-fetch-site') === 'cross-site') {
      throw new ApiError(403, 'FORBIDDEN', 'This request must come from the FindIt origin.');
    }
    next();
  };
}
