import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { config, isProduction, root } from './config.js';

export async function localReplicaSet({ persist = false } = {}) {
  const { MongoMemoryReplSet } = await import('mongodb-memory-server-core');
  const useFixture = persist && process.env.NODE_ENV !== 'test';
  const directory = join(root, '.local', 'database');
  if (useFixture) await mkdir(directory, { recursive: true });
  return MongoMemoryReplSet.create({
    binary: {
      downloadDir: join(root, '.local', 'mongo-bin'),
      version: process.env.MONGOMS_VERSION || '8.0.24',
    },
    instanceOpts: useFixture
      ? [{ dbPath: directory, port: Number(process.env.LOCAL_MONGO_PORT || 27127) }]
      : [],
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
}

export async function connectDatabase() {
  if (isProduction && !config.database)
    throw new Error('Set MONGODB_URI to a MongoDB replica set.');
  const local = config.database ? null : await localReplicaSet({ persist: true });
  try {
    await mongoose.connect(config.database || local.getUri('just-play'), {
      autoIndex: true,
      serverSelectionTimeoutMS: 10_000,
    });
  } catch (error) {
    await local?.stop({ doCleanup: false, force: false });
    throw error;
  }
  return async () => {
    await mongoose.disconnect();
    await local?.stop({ doCleanup: false, force: false });
  };
}
