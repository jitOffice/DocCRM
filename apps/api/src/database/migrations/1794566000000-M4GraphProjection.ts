import type { MigrationInterface, QueryRunner } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { GRAPH_PERMISSION_NAMES } from '../../graph/graph-ontology';
export class M4GraphProjection1794566000000 implements MigrationInterface {
  name = 'M4GraphProjection1794566000000';
  async up(r: QueryRunner) {
    await r.query(
      `CREATE TABLE IF NOT EXISTS graph_outbox(id varchar(36) PRIMARY KEY,source_kind varchar(32) NOT NULL,source_id varchar(36) NOT NULL,status varchar(20) NOT NULL,attempts int NOT NULL DEFAULT 0,generation int NOT NULL DEFAULT 1,error_code varchar(40) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),KEY idx_graph_outbox_pending(status,attempts,id),KEY idx_graph_outbox_source(source_kind,source_id,created_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE IF NOT EXISTS graph_projection_lock(source_key varchar(80) PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    await r.query(
      `CREATE TABLE IF NOT EXISTS graph_rebuild(id varchar(36) PRIMARY KEY,created_by varchar(36) NOT NULL,status varchar(20) NOT NULL,kind_index int NOT NULL DEFAULT 0,resume_cursor varchar(100) NOT NULL DEFAULT '',processed int NOT NULL DEFAULT 0,error_code varchar(40) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),updated_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),KEY idx_graph_rebuild_status(status,updated_at)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
    );
    for (const [code, name] of Object.entries(GRAPH_PERMISSION_NAMES)) {
      await r.query(
        'INSERT IGNORE INTO sys_permission(id,code,name,module,action,description,status) VALUES(?,?,?,?,?,?,?)',
        [randomUUID(), code, name, 'graph', code.split(':')[1], name, 'ACTIVE'],
      );
      const roles =
        code === 'graph:manage'
          ? ['SYS_ADMIN']
          : [
              'SYS_ADMIN',
              'SALES',
              'SALES_MANAGER',
              'PRESALES',
              'LEGAL',
              'DELIVERY',
              'CUSTOMER_SUCCESS',
              'FINANCE',
            ];
      for (const role of roles)
        await r.query(
          'INSERT IGNORE INTO sys_role_permission(role_id,permission_id) SELECT r.id,p.id FROM sys_role r JOIN sys_permission p ON p.code=? WHERE r.code=?',
          [code, role],
        );
    }
  }
  async down(r: QueryRunner) {
    for (const code of Object.keys(GRAPH_PERMISSION_NAMES))
      await r.query('DELETE FROM sys_permission WHERE code=?', [code]);
    for (const table of ['graph_rebuild', 'graph_projection_lock', 'graph_outbox'])
      await r.query('DROP TABLE ' + table);
  }
}
