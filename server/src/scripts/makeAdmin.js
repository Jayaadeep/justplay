import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { connectDatabase } from '../config/database.js';
import { User } from '../models/user.model.js';

export async function makeAdmin(identifier) {
  const clean = String(identifier || '')
    .trim()
    .toLowerCase();
  if (!clean) throw new Error('Pass a username or email address.');
  const user = await User.findOneAndUpdate(
    {
      deletedAt: null,
      $or: [{ email: clean }, { username: clean.replace(/^@/, '') }],
    },
    { $set: { isAdmin: true } },
    { new: true },
  ).select('+email +isAdmin name username');
  if (!user) throw new Error(`No active user found for "${identifier}".`);
  return user;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const target = process.argv[2];
  const disconnect = await connectDatabase();
  try {
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
    const user = await makeAdmin(target);
    console.info(`Promoted ${user.name} (@${user.username}) to admin.`);
  } finally {
    await disconnect();
  }
}
