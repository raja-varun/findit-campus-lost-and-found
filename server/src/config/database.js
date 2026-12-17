import mongoose from 'mongoose';
import { Session } from '../models/session.js';
import { User } from '../models/user.js';
import { Item } from '../models/item.js';
import { Claim } from '../models/claim.js';
import { ModerationAction } from '../models/moderation-action.js';

export async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    autoIndex: false,
    autoCreate: false,
    bufferCommands: false,
    serverSelectionTimeoutMS: 3000,
    socketTimeoutMS: 10_000,
  });
}

export function initializeAuthIndexes() {
  return Promise.all([User.createIndexes(), Session.createIndexes()]);
}

export function initializeItemIndexes() {
  return Promise.all([Item.createIndexes(), Claim.createIndexes(), ModerationAction.createIndexes()]);
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

export async function isDatabaseReady() {
  if (!isDatabaseConnected()) return false;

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
