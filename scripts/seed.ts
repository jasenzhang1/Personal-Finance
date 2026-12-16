/** Loads demo data into the local database:  npm run seed   (npm run seed -- --clear to remove it) */
import path from "node:path";
import { createDb } from "../src/lib/db";
import { clearDemo, seedDemo } from "../src/lib/demo";
import { today } from "../src/lib/format";

const file = process.env.DATABASE_PATH || path.join(process.cwd(), "data", "finance.db");
const db = createDb(file);
if (process.argv.includes("--clear")) {
  clearDemo(db);
  console.log("Removed demo data from", file);
} else {
  seedDemo(db, today());
  const n = db.prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number };
  console.log(`Demo data loaded into ${file} (${n.n} transactions)`);
}
