import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.documentTemplate.deleteMany({
    where: { type: { in: ["WORK_CONFIRMATION", "INCOME_CONFIRMATION", "BANK_INTRO_LETTER", "VISA_LETTER", "AUTHORIZATION_LETTER"] } },
  });

  await prisma.documentTemplate.create({
    data: {
      name: "Giấy ủy quyền",
      type: "AUTHORIZATION_LETTER",
      description: "Ủy quyền cho cá nhân thực hiện công việc thay mặt",
      fields: [
        { key: "authorized_user", label: "Người được ủy quyền", type: "user", required: true },
        { key: "scope",           label: "Nội dung ủy quyền",   type: "textarea", required: true },
        { key: "valid_until",     label: "Có hiệu lực đến ngày", type: "date", required: true },
        { key: "notes",           label: "Ghi chú thêm",         type: "textarea", required: false },
      ],
    },
  });

  console.log("created: Giấy ủy quyền");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
