import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes passwords with Argon2id and verifies them', async () => {
    const passwordHash = await service.hash('strong-password-123');

    expect(passwordHash).toContain('$argon2id$');
    await expect(service.verify(passwordHash, 'strong-password-123')).resolves.toBe(true);
    await expect(service.verify(passwordHash, 'wrong-password')).resolves.toBe(false);
  });

  it('returns false for malformed hashes', async () => {
    await expect(service.verify('not-a-hash', 'anything')).resolves.toBe(false);
  });

  it('performs a dummy verification for unknown users', async () => {
    await expect(service.verifyDummy('unknown-user-password')).resolves.toBe(false);
  });
});
