import { ConflictException } from '@nestjs/common';
import { AiProviderService } from './ai-provider.service';

function createService() {
  const runner = {
    hasTable: jest.fn().mockResolvedValue(true),
    hasColumn: jest.fn().mockResolvedValue(true),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const repository = {
    find: jest.fn(),
    findOneBy: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const db = {
    createQueryRunner: jest.fn().mockReturnValue(runner),
    getRepository: jest.fn().mockReturnValue(repository),
    transaction: jest.fn(),
  };
  const vault = { encrypt: jest.fn(), decrypt: jest.fn() };
  const config = { get: jest.fn().mockReturnValue('http://127.0.0.1:11434') };
  return {
    service: new AiProviderService(db as never, config as never, vault as never),
    runner,
    repository,
  };
}

describe('personal AI provider isolation', () => {
  it('loads only the current account provider rows and never returns encrypted keys', async () => {
    const { service, repository } = createService();
    repository.find.mockResolvedValue([
      {
        id: 'provider-a',
        ownerUserId: 'user-a',
        providerCode: 'deepseek',
        name: 'DeepSeek',
        hasKey: true,
        encryptedKey: 'ciphertext-must-not-leak',
        enabled: true,
        isDefault: true,
        model: 'deepseek-chat',
        temperature: 0.7,
        updatedAt: new Date('2026-11-17T00:00:00.000Z'),
        consentVersion: '2026-11-17-v1',
        consentAt: new Date('2026-11-17T00:00:00.000Z'),
      },
    ]);

    const result = await service.personalSettings('user-a');

    expect(repository.find).toHaveBeenCalledWith({
      where: { ownerUserId: 'user-a' },
      order: { updatedAt: 'DESC' },
    });
    expect(result.activeProvider).toBe('deepseek');
    expect(result.providers.find((item) => item.provider === 'deepseek')?.configured).toBe(true);
    expect(JSON.stringify(result)).not.toContain('ciphertext-must-not-leak');
  });

  it('selects the current account default before considering a global provider', async () => {
    const { service, repository } = createService();
    const personal = {
      id: 'provider-a',
      ownerUserId: 'user-a',
      providerCode: 'deepseek',
      enabled: true,
      isDefault: true,
    };
    repository.findOneBy.mockResolvedValue(personal);

    await expect(service.getDefault('user-a')).resolves.toBe(personal);

    expect(repository.findOneBy).toHaveBeenCalledWith({
      ownerUserId: 'user-a',
      isDefault: true,
      enabled: true,
    });
  });

  it('rejects invoking a personal provider unless it belongs to the current user', async () => {
    const { service, repository } = createService();
    const query = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn().mockResolvedValue(null),
    };
    repository.createQueryBuilder.mockReturnValue(query);

    await expect(service.invoke('provider-a', 'user-b', [])).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(query.where).toHaveBeenCalledWith(
      expect.stringContaining('p.owner_user_id=:userId'),
      { id: 'provider-a', userId: 'user-b' },
    );
  });
});
