import {
  hashLegacyScryptPassword,
  hashPassword,
  isBcryptHash,
  needsPasswordRehash,
  verifyPassword,
} from './password.util';

describe('password.util (bcrypt + legacy scrypt compatibility)', () => {
  it('stores new passwords as bcrypt hashes and verifies valid/invalid passwords', async () => {
    const hash = await hashPassword('StrongPass123!');
    expect(isBcryptHash(hash)).toBe(true);
    expect(needsPasswordRehash(hash)).toBe(false);

    await expect(verifyPassword('StrongPass123!', hash)).resolves.toBe(true);
    await expect(verifyPassword('WrongPass123!', hash)).resolves.toBe(false);
  });

  it('verifies legacy scrypt hashes and flags them for rehash', async () => {
    const legacyHash = await hashLegacyScryptPassword('LegacyPass123!');
    expect(isBcryptHash(legacyHash)).toBe(false);
    expect(needsPasswordRehash(legacyHash)).toBe(true);

    await expect(verifyPassword('LegacyPass123!', legacyHash)).resolves.toBe(true);
    await expect(verifyPassword('WrongLegacy!', legacyHash)).resolves.toBe(false);
  });
});
