import mongoose from 'mongoose';

export async function transaction(work) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session), {
      readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' },
    });
  } finally {
    await session.endSession();
  }
}
