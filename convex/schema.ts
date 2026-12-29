import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const fields = {
  key: v.string(),
  kind: v.union(v.literal("client"), v.literal("employment"), v.literal("internal"), v.literal("experiment"), v.literal("demo")),
  title: v.string(),
  contribution: v.string(),
  source: v.string(),
  outcome: v.optional(v.string()),
  canShare: v.boolean(),
  referenceConsentDate: v.optional(v.string()),
};

export default defineSchema({
  experience: defineTable({ ...fields, owner: v.string() }).index("by_owner_key", ["owner", "key"]),
});
