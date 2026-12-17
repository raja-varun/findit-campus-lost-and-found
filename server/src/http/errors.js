export class ApiError extends Error {
  constructor(status, code, message, details, options) {
    super(message, options);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function invalidInput(details) {
  return new ApiError(400, 'VALIDATION_ERROR', 'One or more fields are invalid.', details);
}

export function databaseUnavailable() {
  return new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database is unavailable.');
}

const databaseErrors = new Set([
  'MongoNetworkError', 'MongoNetworkTimeoutError', 'MongoNotConnectedError',
  'MongoPoolClearedError', 'MongoServerSelectionError', 'MongooseServerSelectionError',
]);

export function handleApiError(error, _request, response, next) {
  if (response.headersSent) return next(error);

  let failure = error;
  if (error.type === 'entity.too.large') {
    failure = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 16 KiB.');
  } else if (['encoding.unsupported', 'charset.unsupported'].includes(error.type)) {
    failure = new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported request encoding.');
  } else if (['entity.parse.failed', 'request.size.invalid', 'request.aborted'].includes(error.type)) {
    failure = invalidInput([{ field: 'body', message: 'Enter a valid JSON object.' }]);
  } else if (databaseErrors.has(error.name)) {
    failure = databaseUnavailable();
  } else if (!(error instanceof ApiError)) {
    failure = new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred.');
  }

  const { status, code, message, details } = failure;
  response.status(status).json({ error: { code, message, ...(details && { details }) } });
}
