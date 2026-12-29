import { expect, test } from "bun:test";
import { copy } from "../src/db/copy";
import { PGlite } from "@electric-sql/pglite";

test("database copy preserves dates and JSON with active foreign keys and refuses a second merge", async () => {
  const source = new PGlite();
  const target = new PGlite();
  try {
    const ddl = "CREATE TABLE parent(id int PRIMARY KEY); CREATE TABLE child(id int REFERENCES parent(id), due date, data jsonb);";
    await source.exec(ddl + `INSERT INTO parent VALUES(1); INSERT INTO child VALUES(1,'2026-01-15','[1,2]');`);
    await target.exec(ddl);
    await target.transaction(tx => copy(source, tx));
    expect((await target.query("SELECT due::text, data FROM child")).rows).toEqual([{ due: "2026-01-15", data: [1,2] }]);
    await expect(target.transaction(tx => copy(source, tx))).rejects.toThrow("already has rows");
  } finally { await Promise.all([source.close(),target.close()]); }
}, 30000);
