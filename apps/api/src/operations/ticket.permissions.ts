export const TICKET_PERMISSIONS = {
  'ops:ticket:read': '查看服务工单与统计',
  'ops:ticket:create': '创建服务工单',
  'ops:ticket:update': '编辑及处理服务工单',
  'ops:ticket:assign': '分配及转派服务工单',
  'ops:ticket:accept': '受理服务工单',
  'ops:ticket:close': '确认关闭服务工单',
  'ops:ticket:feedback': '登记客户服务评价',
};
export const TICKET_ROLES = ['SALES', 'SALES_MANAGER', 'CUSTOMER_SUCCESS'];
export const TICKET_ACTIONS = Object.keys(TICKET_PERMISSIONS).map((code) => code.split(':')[2]);
