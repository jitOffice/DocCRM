import 'reflect-metadata';
import assert from 'node:assert/strict';
import { AppDataSource } from './data-source';
const groups: Record<string, string[]> = {
  M6PersonalAiProviders1794575000000: [],
  M2DocumentSnapshots1794574000000: [
    'crm_document_save_state',
    'crm_document_save_request',
    'crm_document_snapshot',
    'crm_document_comment',
  ],
  AdminCompanyReadOnly1794573000000: ['admin_company_read_backup'],
  M6ReassignPolicyRepair1794572000000: ['m6_reassign_repair_backup'],
  M6Phase1Closeout1794571000000: ['contract_amendment', 'delivery_handover'],
  InitSystemTables1763000000000: ['sys_user', 'sys_refresh_token', 'sys_operation_log'],
  M1OrganizationPermissions1763200000000: [
    'sys_department',
    'sys_department_member',
    'sys_role',
    'sys_user_role',
    'sys_permission',
    'sys_role_permission',
    'sys_role_data_scope',
    'sys_data_share',
  ],
  M1CrmCore1794550000000: ['customer', 'contact', 'lead', 'opportunity', 'task', 'activity'],
  M1FinanceCore1794556000000: [
    'quote',
    'quote_revision',
    'contract',
    'contract_revision',
    'payment_plan',
    'payment_receipt',
  ],
  M1Notifications1794558000000: ['sys_notification'],
  M1Approvals1794560000000: [
    'approval_template',
    'approval_template_node',
    'approval_instance',
    'approval_task',
    'approval_action',
  ],
  M1GDocumentBindings1794561000000: ['biz_document_binding'],
  M1GJitwordSessions1794562000000: ['biz_jitword_session'],
  M3LocalDocuments1794563000000: ['local_document', 'document_chunk'],
  M3AiProviders1794564000000: ['ai_provider', 'ai_call_log'],
  M3AiWorkspace1794565000000: ['ai_conversation', 'ai_run', 'ai_action_draft'],
  M4GraphProjection1794566000000: ['graph_outbox', 'graph_projection_lock', 'graph_rebuild'],
  M6ClientLifecycle1794567000000: [],
  M6Delivery1794568000000: ['delivery_project', 'delivery_milestone'],
  M6ServiceTickets1794569000000: [
    'service_ticket',
    'service_ticket_record',
    'service_ticket_attachment',
  ],
  M6CustomerSuccess1794570000000: ['customer_success_plan'],
  AiTaskCreation1795400000000: ['ai_task_creation'],
  AiTaskSuggestionAndFeedback1795450000000: ['ai_task_suggestion'],
  SalesPaymentReadScope1795451000000: ['sales_payment_read_backup'],
  OwnerAssignmentShareSource1795452000000: [],
};
async function verify() {
  if (
    process.env.NODE_ENV === 'production' ||
    AppDataSource.options.database !== 'doccrm_migration_test'
  )
    throw new Error('Migration roundtrip is restricted to doccrm_migration_test');
  await AppDataSource.initialize();
  try {
    const names = async () =>
      ((await AppDataSource.query('SHOW TABLES')) as Array<Record<string, string>>).map(
        (row) => Object.values(row)[0],
      );
    await AppDataSource.runMigrations();
    const applied = (await AppDataSource.query('SELECT name FROM migrations ORDER BY id')) as {
      name: string;
    }[];
    assert.equal(applied.length, AppDataSource.migrations.length);
    for (const migration of applied) {
      assert(groups[migration.name], 'Add table assertions for ' + migration.name);
      for (const table of groups[migration.name]) assert((await names()).includes(table));
    }
    for (const table of ['customer', 'lead'])
      assert(
        (await AppDataSource.query('SHOW COLUMNS FROM `' + table + "` LIKE 'is_public_pool'"))
          .length === 1,
      );
    for (const column of [
      'owner_user_id',
      'provider_code',
      'consent_version',
      'consent_at',
      'deleted_at',
      'default_slot',
    ])
      assert.equal(
        (await AppDataSource.query('SHOW COLUMNS FROM ai_provider LIKE ?', [column])).length,
        1,
        'personal AI migration must add ' + column,
      );
    for (const migration of [...applied].reverse()) {
      await AppDataSource.undoLastMigration();
      if (migration.name === 'M6PersonalAiProviders1794575000000')
        for (const column of [
          'owner_user_id',
          'provider_code',
          'consent_version',
          'consent_at',
          'deleted_at',
        ])
          assert.equal(
            (await AppDataSource.query('SHOW COLUMNS FROM ai_provider LIKE ?', [column])).length,
            0,
            'personal AI migration down must remove ' + column,
          );
      if (migration.name === 'M6ClientLifecycle1794567000000')
        for (const table of ['customer', 'lead'])
          assert.equal(
            (await AppDataSource.query('SHOW COLUMNS FROM `' + table + "` LIKE 'is_public_pool'"))
              .length,
            0,
          );
      for (const table of groups[migration.name])
        assert(!(await names()).includes(table), migration.name + ' did not remove ' + table);
    }
    await AppDataSource.runMigrations();
    assert.equal(
      ((await AppDataSource.query('SELECT name FROM migrations')) as unknown[]).length,
      applied.length,
    );
    console.log(
      'PASS: ' +
        applied.length +
        ' migrations up -> individually verified reverse down -> up; doccrm_migration_test only',
    );
  } finally {
    await AppDataSource.destroy();
  }
}
void verify().catch(() => {
  console.error('Migration roundtrip failed; inspect dedicated verification database');
  process.exitCode = 1;
});
