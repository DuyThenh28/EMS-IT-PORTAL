import fs from "fs";
import readline from "readline";
import path from "path";

const DUMP_PATH = "D:\\SourceCode\\data-full-export.sql";
const OUTPUT_PATH = path.join(__dirname, "..", "scratch", "pour-data.sql");

// Create scratch directory if not exists
const scratchDir = path.dirname(OUTPUT_PATH);
if (!fs.existsSync(scratchDir)) {
  fs.mkdirSync(scratchDir, { recursive: true });
}

const skipTables = new Set([
  "BotSideEffect",
  "Request",
  "RequestAttachment",
  "UploadFinalization",
  "_prisma_migrations",
  "approval_requests",
  "asset_requests",
  "audit_logs",
  "change_linked_requests",
  "comments",
  "csat_responses",
  "daily_request_counters",
  "problem_incidents",
  "request_steps",
  "request_watchers",
  "workflow_approvals",
  "workflow_instances",
  "workflow_step_logs"
]);

async function main() {
  console.log(`Reading SQL dump from: ${DUMP_PATH}`);
  console.log(`Writing filtered SQL to: ${OUTPUT_PATH}`);

  if (!fs.existsSync(DUMP_PATH)) {
    console.error(`Error: Dump file not found at ${DUMP_PATH}`);
    process.exit(1);
  }

  const instream = fs.createReadStream(DUMP_PATH);
  const outstream = fs.createWriteStream(OUTPUT_PATH);
  const rl = readline.createInterface({
    input: instream,
    crlfDelay: Infinity
  });

  // Write initialization
  outstream.write("SET session_replication_role = 'replica';\n\n");

  let shouldCopy = false;
  let lineCount = 0;
  let copiedTablesCount = 0;

  for await (const line of rl) {
    lineCount++;
    if (lineCount % 100000 === 0) {
      console.log(`  Processed ${lineCount} lines...`);
    }

    // Match COPY public."TableName" or COPY public.TableName
    const copyMatch = line.match(/^COPY\s+public\.("([^"]+)"|(\w+))/i);
    if (copyMatch) {
      const tableName = copyMatch[2] || copyMatch[3];
      if (skipTables.has(tableName)) {
        shouldCopy = false;
      } else {
        shouldCopy = true;
        copiedTablesCount++;
        // Truncate before copying to avoid duplicate key errors
        outstream.write(`TRUNCATE TABLE public."${tableName}" CASCADE;\n`);
        outstream.write(`${line}\n`);
      }
      continue;
    }

    if (line.trim() === "\\.") {
      if (shouldCopy) {
        outstream.write("\\.\n\n");
      }
      shouldCopy = false;
      continue;
    }

    if (shouldCopy) {
      outstream.write(`${line}\n`);
    }
  }

  // Restore session replication role
  outstream.write("SET session_replication_role = 'origin';\n");
  outstream.end();

  console.log(`Done! Filtered COPY blocks for ${copiedTablesCount} tables.`);
  console.log(`Output SQL written to ${OUTPUT_PATH}`);
}

main().catch(console.error);
