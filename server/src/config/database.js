import mongoose from 'mongoose';

export async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    autoIndex: false,
    autoCreate: false,
    serverSelectionTimeoutMS: 3000,
  });
}

export async function isDatabaseReady() {
  if (mongoose.connection.readyState !== 1) return false;

  try {
    await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1000 });
    return true;
  } catch {
    return false;
  }
}

export function disconnectDatabase() {
  return mongoose.disconnect();
}
