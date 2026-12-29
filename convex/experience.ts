import { mutationGeneric, queryGeneric, type Auth, type DataModelFromSchemaDefinition, type GenericDatabaseReader } from "convex/server";
import { v } from "convex/values";
import schema, { fields } from "./schema";

type Reader = GenericDatabaseReader<DataModelFromSchemaDefinition<typeof schema>>;

async function ownerId(auth: Auth) {
  const identity = await auth.getUserIdentity();
  if (!identity) throw new Error("Sign in required");
  return identity.tokenIdentifier;
}

function find(db: Reader, owner: string, key: string) {
  return db.query("experience").withIndex("by_owner_key", q =>
    q.eq("owner", owner).eq("key", key)
  ).unique();
}

export const list = queryGeneric({
  args: {},
  handler: async ({ auth, db }) => {
    const owner = await ownerId(auth);
    const records = await db.query("experience")
      .withIndex("by_owner_key", q => q.eq("owner", owner)).collect();
    return records.map(({ owner: _, ...record }) => record);
  },
});

export const save = mutationGeneric({
  args: fields,
  handler: async ({ auth, db }, entry) => {
    const owner = await ownerId(auth);
    const { key, title, contribution, source, referenceConsentDate: date } = entry;
    if (![key, title, contribution, source].every(value => value.trim())) {
      throw new Error("Key, title, contribution and source are required");
    }
    if (date !== undefined) {
      if (entry.kind !== "client") throw new Error("Only client work can record reference consent");
      const timestamp = Date.parse(date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(timestamp) ||
          new Date(timestamp).toISOString().slice(0, 10) !== date || timestamp > Date.now()) {
        throw new Error("Invalid consent date");
      }
    }
    const existing = await find(db, owner, key);
    if (!existing) return db.insert("experience", { ...entry, owner });
    // Replace so omitted consent is revoked instead of surviving an edit.
    await db.replace(existing._id, { ...entry, owner });
    return existing._id;
  },
});

export const remove = mutationGeneric({
  args: { key: v.string() },
  handler: async ({ auth, db }, { key }) => {
    const existing = await find(db, await ownerId(auth), key);
    if (existing) await db.delete(existing._id);
  },
});
