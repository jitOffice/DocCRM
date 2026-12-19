import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { AppDataSource } from '../src/database/data-source';
import { RbacSeedService } from '../src/rbac/rbac-seed.service';
import { M6ReassignPolicyRepair1794572000000 } from '../src/database/migrations/1794572000000-M6ReassignPolicyRepair';
describe('R01 real migration policy installation/upgrade order', () => {
  jest.setTimeout(120000);
  let db: DataSource;
  let clean: unknown;
  const policy = async () =>
    db.query(
      "SELECT r.code,p.code permission FROM sys_role r JOIN sys_role_permission rp ON rp.role_id=r.id JOIN sys_permission p ON p.id=rp.permission_id WHERE r.code IN ('SALES','DELIVERY','SALES_MANAGER','SYS_ADMIN') AND p.code LIKE 'ops:delivery:%' ORDER BY r.code,p.code",
    );
  const assertPolicy = async () => {
    const rows = await policy();
    for (const code of ['SALES', 'DELIVERY'])
      expect(
        rows.some((r: any) => r.code === code && r.permission === 'ops:delivery:reassign'),
      ).toBe(false);
    for (const code of ['SALES_MANAGER'])
      expect(
        rows.some((r: any) => r.code === code && r.permission === 'ops:delivery:reassign'),
      ).toBe(true);
    expect(
      rows.some((r: any) => r.code === 'SYS_ADMIN' && r.permission === 'ops:delivery:reassign'),
    ).toBe(true);
    for (const code of ['SALES', 'DELIVERY', 'SALES_MANAGER'])
      for (const action of ['read', 'create', 'update', 'accept'])
        expect(
          rows.some((r: any) => r.code === code && r.permission === 'ops:delivery:' + action),
        ).toBe(true);
  };
  beforeAll(async () => {
    db = new DataSource({ ...AppDataSource.options, database: 'doccrm_migration_test' } as any);
    if (db.options.database !== 'doccrm_migration_test') throw new Error('migration database only');
    await db.initialize();
    // Exclusive migration-validation database: recreate its tables to cover a truly empty install,
    // including recovery from a prior failed MySQL DDL attempt. This is never doccrm_dev.
    if (db.options.database !== 'doccrm_migration_test')
      throw new Error('Refuse non-test schema clear');
    await db.dropDatabase();
    await db.runMigrations();
  });
  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
  });
  it('A: empty full migration then seed grants only the formal default roles', async () => {
    while ((await db.query('SELECT id FROM migrations')).length) await db.undoLastMigration();
    await db.runMigrations();
    await new RbacSeedService(db).seedDefaults();
    await assertPolicy();
    clean = await policy();
  });
  it('B/F: existing role seed at migration 5 then upgrade has the same final policy', async () => {
    while ((await db.query('SELECT id FROM migrations')).length > 5) await db.undoLastMigration();
    await new RbacSeedService(db).seedDefaults();
    await db.runMigrations();
    await assertPolicy();
    expect(await policy()).toEqual(clean);
  });
  it('C/D/E: repairs legacy default grants/scopes idempotently and preserves admin, manager, custom roles/scopes and unrelated grants', async () => {
    const permission = (
      await db.query("SELECT id FROM sys_permission WHERE code='ops:delivery:reassign'")
    )[0].id;
    for (const code of ['SALES', 'DELIVERY']) {
      const role = (await db.query('SELECT id FROM sys_role WHERE code=?', [code]))[0].id;
      await db.query('INSERT IGNORE INTO sys_role_permission(role_id,permission_id) VALUES(?,?)', [
        role,
        permission,
      ]);
      await db.query(
        "INSERT IGNORE INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) VALUES(?,?,'delivery','reassign','SELF',0)",
        [randomUUID(), role],
      );
    }
    for (const code of ['ADMIN', 'CUSTOM_DELIVERY_REASSIGN']) {
      await db.query(
        "INSERT IGNORE INTO sys_role(id,code,name,status,is_system) VALUES(?,?,?,'ACTIVE',0)",
        [randomUUID(), code, code],
      );
      await db.query(
        'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT id,? FROM sys_role WHERE code=?',
        [permission, code],
      );
    }
    const customScope = randomUUID();
    await db.query(
      "INSERT INTO sys_role_data_scope(id,role_id,resource_code,action,scope_type,include_descendants) SELECT ?,id,'delivery','reassign','ALL',0 FROM sys_role WHERE code='CUSTOM_DELIVERY_REASSIGN'",
      [customScope],
    );
    const repair = new M6ReassignPolicyRepair1794572000000();
    const r = db.createQueryRunner();
    try {
      await repair.up(r);
      await repair.up(r);
      await assertPolicy();
      expect(
        (
          await db.query(
            "SELECT ds.id FROM sys_role_data_scope ds JOIN sys_role r ON r.id=ds.role_id WHERE r.code IN ('SALES','DELIVERY') AND ds.resource_code='delivery' AND ds.action='reassign' AND ds.scope_type='SELF'",
          )
        ).length,
      ).toBe(0);
      expect(
        (await db.query('SELECT id FROM sys_role_data_scope WHERE id=?', [customScope])).length,
      ).toBe(1);
      for (const code of ['ADMIN', 'CUSTOM_DELIVERY_REASSIGN'])
        expect(
          (
            await db.query(
              'SELECT rp.role_id FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id WHERE r.code=? AND rp.permission_id=?',
              [code, permission],
            )
          ).length,
        ).toBe(1);
      await repair.down(r);
      expect(
        (
          await db.query(
            "SELECT rp.role_id FROM sys_role_permission rp JOIN sys_role r ON r.id=rp.role_id WHERE r.code='SALES' AND rp.permission_id=?",
            [permission],
          )
        ).length,
      ).toBe(1);
      await repair.up(r);
      await assertPolicy();
    } finally {
      await r.release();
    }
  });
  it('repeated role seeds cannot reintroduce forbidden default grants', async () => {
    await new RbacSeedService(db).seedDefaults();
    await new RbacSeedService(db).seedDefaults();
    await assertPolicy();
  });
});
