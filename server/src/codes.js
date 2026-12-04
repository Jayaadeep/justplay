import { randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Generate a 6-character code without ambiguous 0/O/1/I characters. */
export function makeJoinCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ALPHABET[randomInt(0, ALPHABET.length)];
  }
  return code;
}

/** Generate a unique 6-character code against a Mongoose model field. */
export async function uniqueCode(Model, field = 'code', session = null) {
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const candidate = makeJoinCode(6);
    const exists = await Model.exists({ [field]: candidate }).session(session || null);
    if (!exists) return candidate;
  }
  return makeJoinCode(6);
}
