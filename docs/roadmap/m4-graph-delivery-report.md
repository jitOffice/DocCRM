# M4 业务图谱实现与验证

2026-11-15。MySQL 是唯一事实源，FalkorDB 只存关系投影。整个项目未完成。

## 本体及同步

节点：customer、contact、lead、opportunity、task、activity、quote、contract、payment、receipt、document、binding、user、department；后续 M6 又接入 delivery、milestone，共 16 类。完整映射位于 `graph-ontology.ts`。图中只保存 kind/id/key，不存名称、联系方式、金额或文档正文；读取时从当前有权限的 MySQL 记录补充展示。

关系：负责人、部门归属、联系人任职、客户/商机/合同/应收归属、线索来源及转化、主要联系人、来源报价、文档业务归属、上级部门。关系从现有字段提取，不虚构人脉或隐含业务事实。

TypeORM Subscriber 将实体保存/删除事件写入同一 MySQL 事务的 graph_outbox；既有 CRM/Finance 批量软删除显式写事件。回滚不留下 Outbox。Bull 定时拉取，按 source_key 加锁，重新读取当前事实并幂等替换该节点的出边，支持删除与重试。外部手工 SQL 不经过 Subscriber，需受控重建补偿。

Migration 12 `1794566000000-M4GraphProjection`：graph_outbox、graph_projection_lock、graph_rebuild。只在独立测试库验证。重建按类型/主键分页保存游标，失败可续接；只处理 DocCRMEntity 标签，不清理其它图。已有影子节点的过期关系会逐项清扫。

## 查询和页面

`/graph`：搜索、类型筛选、点击侧栏、展开/收缩、关系过滤、缩放、路径查询及业务详情跳转；真实 SVG 节点来源于 API。每次查询最多 150 个节点、深度最多 3，避免无界图遍历。用户/部门侧栏不伪造无权跳转。

查询先校验根节点 MySQL 权限，再遍历候选，随后对每个节点和边重新检查当前 MySQL 事实及权限。旧投影和未同步的所有权变更不能成为授权依据。接口不接收任意 Cypher。

`/admin/graph`：同步统计、失败事件重试、重建/失败续接、按类型计数核查及操作审计。graph:read 分配个人业务角色，graph:manage 分配 SYS_ADMIN。

接口：GET graph/search、graph/query、graph/status、graph/consistency；POST graph/events/:id/retry、graph/rebuild、graph/rebuild/:id/retry。

## 验证与未完成验收

7 项真实 MySQL/Redis/Bull/FalkorDB 集成通过：事务回滚、幂等、删边、授权查询、实时撤权、重建和统计。浏览器验证自动周期同步及 1440/390 页面；修复了测试 Redis flush 顺序导致定时任务丢失的问题。

当前一致性检查是每类节点计数对照，不能证明所有边完全一致；大规模压测、并发重建策略与文档抽取的人物/风险关系尚未验收。后续新增 M6 实体时必须扩充本体、授权回源和 Outbox，不应复制图谱模块或把未支持对象标为完成。
