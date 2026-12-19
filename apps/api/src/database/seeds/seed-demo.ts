import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { CrmService } from '../../crm/crm.service';
import { PasswordService } from '../../users/password.service';
import { UserEntity } from '../entities/user.entity';
import { RoleEntity } from '../entities/role.entity';
import { UserRoleEntity } from '../entities/user-role.entity';
import { DepartmentEntity } from '../entities/department.entity';
import { DepartmentMemberEntity } from '../entities/department-member.entity';
import { RbacSeedService } from '../../rbac/rbac-seed.service';
import { seedCrm } from './seed-crm';

async function seedDemo() {
  if (process.env.NODE_ENV === 'production') throw new Error('生产环境禁止演示种子');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const db = app.get(DataSource);
    if (db.options.database !== 'doccrm_dev') throw new Error('演示种子只允许 doccrm_dev');
    if (!process.env.SEED_ADMIN_PASSWORD) throw new Error('请在服务端配置本地种子密码');
    await app.get(RbacSeedService).seedDefaults();
    await seedCrm(db);
    const deps = db.getRepository(DepartmentEntity);
    const company =
      (await deps.findOneBy({ code: 'DEMO_COMPANY' })) ??
      (await deps.save(
        deps.create({
          code: 'DEMO_COMPANY',
          name: '[演示] 智联科技',
          type: 'COMPANY',
          status: 'ACTIVE',
        }),
      ));
    const department =
      (await deps.findOneBy({ code: 'DEMO_SALES' })) ??
      (await deps.save(
        deps.create({
          code: 'DEMO_SALES',
          name: '[演示] 客户事业部',
          type: 'DEPARTMENT',
          parentId: company.id,
          status: 'ACTIVE',
        }),
      ));
    const team =
      (await deps.findOneBy({ code: 'DEMO_TEAM' })) ??
      (await deps.save(
        deps.create({
          code: 'DEMO_TEAM',
          name: '[演示] 华东销售团队',
          type: 'TEAM',
          parentId: department.id,
          status: 'ACTIVE',
        }),
      ));
    const roles = [
      'SALES',
      'SALES_MANAGER',
      'PRESALES',
      'LEGAL',
      'DELIVERY',
      'CUSTOMER_SUCCESS',
      'SALES',
    ];
    const names = ['林予安', '陈知远', '许明川', '沈若宁', '陆子衡', '苏念', '周启明'];
    let sales: UserEntity | undefined;
    for (let i = 0; i < roles.length; i++) {
      const email = i === 0 ? 'sales.demo@doccrm.local' : 'demo' + (i + 1) + '@doccrm.local';
      const ur = db.getRepository(UserEntity);
      let u = await ur.findOneBy({ email });
      if (!u)
        u = await ur.save(
          ur.create({
            email,
            username: i === 0 ? 'demo_sales' : 'demo_user_' + (i + 1),
            displayName: '[演示] ' + names[i],
            passwordHash: await app.get(PasswordService).hash(process.env.SEED_ADMIN_PASSWORD),
            primaryDepartmentId: department.id,
            status: 'ACTIVE',
          }),
        );
      if (!u.displayName.startsWith('[演示]')) throw new Error('演示邮箱被非演示账号占用');
      const role = await db.getRepository(RoleEntity).findOneByOrFail({ code: roles[i] });
      if (!(await db.getRepository(UserRoleEntity).findOneBy({ userId: u.id, roleId: role.id })))
        await db.getRepository(UserRoleEntity).insert({ userId: u.id, roleId: role.id });
      if (
        !(await db
          .getRepository(DepartmentMemberEntity)
          .findOneBy({ userId: u.id, departmentId: team.id }))
      )
        await db
          .getRepository(DepartmentMemberEntity)
          .insert({ userId: u.id, departmentId: team.id, isManager: i === 1 });
      if (i === 0) sales = u;
    }
    const crm = app.get(CrmService),
      owner = sales!.id;
    const customerNames = [
      '澄海科技',
      '云岭制造',
      '星河能源',
      '远景医疗',
      '启明数字',
      '瀚川物流',
      '青禾生物',
      '北辰教育',
      '嘉木新材料',
      '天际通信',
      '明德装备',
      '锦程汽车',
      '山海文旅',
      '长风建筑',
      '融川服务',
    ];
    const customers = [];
    for (let i = 0; i < 15; i++) {
      const name = '[演示] ' + customerNames[i];
      const existing = await db.getRepository('customer').findOneBy({ name });
      const row =
        existing ??
        (await crm.save(
          'customer',
          {
            name,
            industry: ['信息技术', '先进制造', '新能源', '医疗健康', '企业服务'][i % 5],
            region: ['上海', '杭州', '苏州', '南京', '合肥'][i % 5],
            source: 'DEMO_SEED_V1',
            status: i % 4 === 0 ? 'PROSPECT' : 'ACTIVE',
            description: '[演示数据] 仅供本地业务验收，非真实客户。',
            teamId: team.id,
          },
          owner,
        ));
      customers.push(row);
    }
    for (let i = 0; i < 25; i++) {
      const name = '[演示] ' + ['王', '李', '张', '刘', '陈'][i % 5] + '经理' + (i + 1);
      if (!(await db.getRepository('contact').findOneBy({ name })))
        await crm.save(
          'contact',
          {
            name,
            customerId: customers[i % 15].id,
            position: ['采购负责人', '技术总监', '财务经理', '项目负责人', '业务总监'][i % 5],
            phone: '1380000' + String(i + 1).padStart(4, '0'),
            decisionRole: i % 3 === 0 ? '决策者' : '影响者',
            isPrimary: i < 15,
            teamId: team.id,
          },
          owner,
        );
    }
    for (let i = 0; i < 20; i++) {
      const name =
        '[演示] ' + ['数字化升级', '平台建设', '服务采购', '运营协同'][i % 4] + '线索 ' + (i + 1);
      if (await db.getRepository('lead').findOneBy({ name })) continue;
      const row = await crm.save(
        'lead',
        {
          name,
          companyName: '[演示] 潜在企业 ' + (i + 1),
          contactName: '[演示] 联系人 ' + (i + 1),
          estimatedAmount: String((i + 1) * 15000) + '.00',
          source: ['行业展会', '官网咨询', '客户推荐', '合作伙伴'][i % 4],
          teamId: team.id,
        },
        owner,
      );
      if (i % 4 !== 0) await crm.save('lead', { status: 'FOLLOWING' }, owner, row.id);
      if (i % 4 === 3)
        await crm.save(
          'lead',
          { status: 'QUALIFIED', qualification: '[演示] 已确认需求、预算与采购周期' },
          owner,
          row.id,
        );
    }
    const ops = [];
    for (let i = 0; i < 10; i++) {
      const name = '[演示] ' + customerNames[i] + '客户协同项目';
      let row = await db.getRepository('opportunity').findOneBy({ name });
      if (!row) {
        row = await crm.save(
          'opportunity',
          {
            name,
            customerId: customers[i].id,
            amount: String((i + 2) * 68000) + '.00',
            expectedCloseDate: '2026-12-20',
            riskLevel: i % 4 === 0 ? 'HIGH' : 'LOW',
            teamId: team.id,
          },
          owner,
        );
        const n = i === 0 ? 4 : i % 4;
        for (const stage of ['QUALIFICATION', 'PROPOSAL', 'NEGOTIATION', 'WON'].slice(0, n))
          await crm.stage(
            row.id,
            { stage, reason: stage === 'WON' ? '[演示] 客户已确认方案' : undefined },
            owner,
          );
      }
      ops.push(row);
    }
    for (let i = 0; i < 30; i++) {
      const name =
        '[演示] ' +
        ['需求沟通', '方案交流', '客户拜访', '项目例会', '商务确认'][i % 5] +
        ' ' +
        (i + 1);
      if (!(await db.getRepository('activity').findOneBy({ name })))
        await crm.save(
          'activity',
          {
            name,
            type: ['CALL', 'MEETING', 'VISIT', 'MEETING', 'EMAIL'][i % 5],
            customerId: customers[i % 15].id,
            content: '[演示数据] 已完成业务沟通，明确下一步方案与负责人。',
            occurredAt: new Date(Date.now() - i * 3600000).toISOString(),
            teamId: team.id,
          },
          owner,
        );
    }
    for (let i = 0; i < 15; i++) {
      const name =
        '[演示] ' +
        ['准备客户方案', '跟进采购计划', '安排需求访谈', '更新商机材料', '确认项目节点'][i % 5] +
        ' ' +
        (i + 1);
      if (!(await db.getRepository('task').findOneBy({ name })))
        await crm.save(
          'task',
          {
            name,
            customerId: customers[i].id,
            dueAt: new Date(Date.now() + (i - 3) * 86400000).toISOString(),
            priority: i < 3 ? 'HIGH' : 'MEDIUM',
            description: '[演示数据] 本地验收任务。',
            teamId: team.id,
          },
          owner,
        );
    }
    console.log(
      'Demo seed complete: 7 marked users / 15 customers / 25 contacts / 20 leads / 10 opportunities / 30 activities / 15 tasks. Login: sales.demo@doccrm.local; password uses existing server SEED_ADMIN_PASSWORD. Existing rows preserved.',
    );
  } finally {
    await app.close();
  }
}
seedDemo().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Demo seed failed');
  process.exitCode = 1;
});
