// Applies pending ./drizzle migrations to the active database. Migration,
// single-process locking, and backups all live in src/db (getDb runs them on
// open), so this script just opens the DB — it refuses cleanly if the dev
// server already has it open, instead of corrupting .pgdata.
import { getDb } from "../src/db";

getDb()
  .then(() => {
    console.log("db ready");
    process.exit(0);
  })
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
