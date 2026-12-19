import type { MigrationInterface, QueryRunner } from 'typeorm';
export class M1Notifications1794558000000 implements MigrationInterface {
  name = 'M1Notifications1794558000000';
  async up(r: QueryRunner): Promise<void> {
    await r.query(
      'CREATE TABLE `sys_notification` (id varchar(36) NOT NULL PRIMARY KEY,recipient_id varchar(36) NOT NULL,event_key varchar(191) NOT NULL,kind varchar(50) NOT NULL,title varchar(191) NOT NULL,resource_code varchar(32) NULL,resource_id varchar(36) NULL,read_at datetime(6) NULL,created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),UNIQUE KEY uq_notification_event_recipient (event_key,recipient_id),KEY idx_notification_recipient_created (recipient_id,created_at),KEY idx_notification_recipient_unread (recipient_id,read_at),CONSTRAINT fk_notification_recipient FOREIGN KEY (recipient_id) REFERENCES sys_user(id) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci',
    );
  }
  async down(r: QueryRunner): Promise<void> {
    await r.query('DROP TABLE `sys_notification`');
  }
}
