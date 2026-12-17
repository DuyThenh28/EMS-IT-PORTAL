import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import fs from "fs";
import path from "path";

const prisma = new PrismaClient();

function slugify(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function parseCSV(csvText: string) {
  const lines: string[][] = [];
  let currentLine: string[] = [];
  let currentToken = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (inQuotes) {
      if (char === "\"") {
        if (nextChar === "\"") {
          currentToken += "\"";
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentToken += char;
      }
    } else {
      if (char === "\"") {
        inQuotes = true;
      } else if (char === ",") {
        currentLine.push(currentToken.trim());
        currentToken = "";
      } else if (char === "\n" || char === "\r") {
        currentLine.push(currentToken.trim());
        currentToken = "";
        if (currentLine.length > 0 && currentLine.some((c) => c !== "")) {
          lines.push(currentLine);
        }
        currentLine = [];
        if (char === "\r" && nextChar === "\n") {
          i++;
        }
      } else {
        currentToken += char;
      }
    }
  }
  if (currentToken || currentLine.length > 0) {
    currentLine.push(currentToken.trim());
    lines.push(currentLine);
  }

  if (lines.length < 2) return [];

  const headers = lines[0].map((h) => h.replace(/^"|"$/g, "").trim());

  return lines.slice(1).map((row) => {
    const obj: any = {};
    headers.forEach((h, index) => {
      let val = row[index] || "";
      val = val.replace(/^"|"$/g, "").trim();
      obj[h] = val;
    });
    return obj;
  });
}

async function main() {
  const csvPath = path.join(process.cwd(), "prisma/SD_Service_Catalog.csv");
  if (!fs.existsSync(csvPath)) {
    console.error("CSV file not found at:", csvPath);
    process.exit(1);
  }

  let csvText = fs.readFileSync(csvPath, "utf8");
  if (csvText.charCodeAt(0) === 0xfeff) {
    csvText = csvText.slice(1);
  }

  const parsedRows = parseCSV(csvText);
  console.log(`Parsed ${parsedRows.length} rows from CSV.`);

  // Look up CNTT department by name — its id is a per-database cuid, not
  // portable across dev/production, so it can't be hard-coded here.
  const dept = await prisma.department.findFirst({
    where: { displayName: "Phòng CNTT" }  });

  if (!dept) {
    process.exit(1);
  }
  const deptId = dept.id;

  console.log(`Found department: ${dept.displayName} (ID: ${dept.id})`);

  let successCount = 0;
  for (const [index, row] of parsedRows.entries()) {
    const title = row.Title || "Others";
    const subcat = row.Service_Catalog || "Others";
    const items = row.Items || "Others";
    const desc = row.Description || "";
    const approval = row.Approval?.toLowerCase() === "true";
    const approvedBy = row.Approved_by || "";
    const serviceLine = row.Service_Line || "";
    const serviceOwner = row.Service_Owner || "";
    const customer = row.Customer || "";
    const sla = row.SLA || "";
    const modified = row.Modified || "";

    // Generate a unique slug to satisfy Prisma unique constraint @@unique([departmentId, slug])
    const baseSlug = slugify(`${title}-${subcat}-${items}`);
    // Append index to slug if duplicate to be 100% safe
    const slug = baseSlug.length > 0 ? baseSlug : `item-${index}`;

    await prisma.serviceCatalogItem.upsert({
      where: {
        departmentId_slug: {
          departmentId: deptId,
          slug: slug
        }
      },
      update: {
        name: items,
        description: desc,
        category: title,
        requiresApproval: approval,
        serviceCatalog: subcat,
        approvedBy: approvedBy,
        serviceLine: serviceLine,
        serviceOwner: serviceOwner,
        customer: customer,
        sla: sla,
        modified: modified,
        isActive: true,
        sortOrder: index
      },
      create: {
        departmentId: deptId,
        slug: slug,
        name: items,
        description: desc,
        category: title,
        requiresApproval: approval,
        serviceCatalog: subcat,
        approvedBy: approvedBy,
        serviceLine: serviceLine,
        serviceOwner: serviceOwner,
        customer: customer,
        sla: sla,
        modified: modified,
        isActive: true,
        sortOrder: index
      }
    });
    successCount++;
  }

  console.log(`✅ Upserted ${successCount} service catalog items into the database.`);
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
