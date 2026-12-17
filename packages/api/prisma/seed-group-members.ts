import "dotenv/config";
import { seedGroupMembers } from "../src/lib/seed-group-members";

if (require.main === module) {
  seedGroupMembers()
    .catch(console.error);
}

