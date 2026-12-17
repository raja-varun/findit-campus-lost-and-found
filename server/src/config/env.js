export function readConfig(env = process.env) {
  const port = env.PORT === undefined ? 4000 : Number(env.PORT);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const mongoUri = env.MONGODB_URI?.trim();
  if (mongoUri && !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
    throw new Error('MONGODB_URI must use a MongoDB URI scheme.');
  }

  return { host: env.HOST?.trim() || '127.0.0.1', port, mongoUri };
}
