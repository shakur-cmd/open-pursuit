import type { PGlite } from "@electric-sql/pglite";
import type { PoolClient } from "pg";

const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';

export async function copy(source: PGlite, client: PoolClient) {
  const tables = "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_migrations' ORDER BY tablename";
  const names = (await source.query<{ tablename: string }>(tables)).rows.map(t => t.tablename);
  const target = (await client.query(tables)).rows.map(t => t.tablename);
  if (!names.length || JSON.stringify(names) !== JSON.stringify(target)) {
    throw Error("Schema mismatch. Run db:push on the source before migration.");
  }
  const table = (name: string) => "public." + quote(name);
  await client.query("LOCK TABLE " + names.map(table).join(", ") + " IN EXCLUSIVE MODE");
  for (const name of names) {
    if ((await client.query(`SELECT 1 FROM ${table(name)} LIMIT 1`)).rows.length) {
      throw Error(`Target table ${name} already has rows. Use an empty destination.`);
    }
  }
  const { rows: deps } = await client.query<{ child: string; parent: string }>(
    `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint fk
     JOIN pg_class c ON c.oid = fk.conrelid JOIN pg_class p ON p.oid = fk.confrelid
     WHERE fk.contype = 'f' AND c.relnamespace = 'public'::regnamespace`
  );
  const pending = new Set(names);
  let total = 0;
  while (pending.size) {
    const name = names.find(n => pending.has(n) && !deps.some(d => d.child === n && pending.has(d.parent)));
    if (!name) throw Error("Cannot copy cyclic foreign keys");
    // PostgreSQL's text representations preserve calendar dates, numeric precision and JSON null.
    const { fields } = await source.query(`SELECT * FROM ${table(name)} LIMIT 0`);
    const columns = fields.map(f => quote(f.name));
    const select = columns.map(c => `${c}::text AS ${c}`).join(", ");
    const { rows } = await source.query(`SELECT ${select} FROM ${table(name)}`, [], { rowMode: "array" });
    const insert = `INSERT INTO ${table(name)} (${columns.join(", ")}) VALUES (${columns.map((_, i) => "$" + (i+1)).join(", ")})`;
    for (const row of rows) await client.query(insert, row as unknown[]);
    total += rows.length;
    pending.delete(name);
  }
  return total;
}
