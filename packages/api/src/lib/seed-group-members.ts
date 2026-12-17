import { prisma } from "./prisma";
import fs from "fs";
import path from "path";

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

export async function seedGroupMembers() {
  const csvPath = path.join(process.cwd(), "prisma/SD_Group_By_User.csv");
  if (!fs.existsSync(csvPath)) {
    console.error("CSV file not found at:", csvPath);
    return { success: false, error: `CSV file not found at ${csvPath}` };
  }

  let csvText = fs.readFileSync(csvPath, "utf8");
  if (csvText.charCodeAt(0) === 0xfeff) {
    csvText = csvText.slice(1);
  }

  const parsedRows = parseCSV(csvText);
  console.log(`Parsed ${parsedRows.length} rows from CSV.`);

  let successCount = 0;
  for (const row of parsedRows) {
    const email = row.Title;
    const groupName = row.Group_Name;
    const roundBin = row.RoundBin?.toLowerCase() === "true";

    if (!email || !groupName) {
      continue;
    }

    await prisma.serviceCatalogGroupMember.upsert({
      where: {
        email_groupName: {
          email,
          groupName,
        },
      },
      update: {
        roundBin,
      },
      create: {
        email,
        groupName,
        roundBin,
      },
    });
    successCount++;
  }

  console.log(`✅ Upserted ${successCount} service catalog group members into the database.`);
  return { success: true, count: successCount };
}
