require('dotenv/config');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
(async () => {
  console.log('== Phân bố role (tất cả user) ==');
  console.log(await p.$queryRawUnsafe(`SELECT role, (password_hash IS NOT NULL) AS has_pwd, COUNT(*)::int AS n FROM users GROUP BY 1,2 ORDER BY 1,2`).catch(async () =>
    p.$queryRawUnsafe(`SELECT role, ("passwordHash" IS NOT NULL) AS has_pwd, COUNT(*)::int AS n FROM "User" GROUP BY 1,2 ORDER BY 1,2`)));
  const users = await p.user.findMany({
    where: {
      OR: [
        { passwordHash: { not: null } },
        { role: { in: ['ADMIN', 'IT', 'DEPT_ADMIN', 'APPROVER'] } },
        { extraRoles: { contains: 'APPROVER' } },
        { extraRoles: { contains: 'ADMIN' } },
      ],
    },
    select: { id: true, email: true, name: true, role: true, extraRoles: true, passwordHash: true, departmentId: true, managerId: true, azureId: true },
    orderBy: [{ role: 'asc' }, { email: 'asc' }],
    take: 60,
  });
  console.log('\n== User có mật khẩu local hoặc quyền quản lý/duyệt (tối đa 60) ==');
  for (const u of users) {
    console.log({ email: u.email, name: u.name, role: u.role, extraRoles: u.extraRoles, localLogin: !!u.passwordHash, sso: !!u.azureId, hasDept: !!u.departmentId, hasManager: !!u.managerId });
  }
  await p.$disconnect();
})().catch(async (e) => { console.error(e); await p.$disconnect(); process.exit(1); });
