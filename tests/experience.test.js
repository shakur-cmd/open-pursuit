import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { anyApi } from "convex/server";
import schema from "../convex/schema";

const api = anyApi.experience;
const sample = { key: "demo", title: "Report", contribution: "Checked totals", source: "local/sample", kind: "experiment", canShare: false };
function setup() {
  const t = convexTest(schema, {
    "./_generated/api.ts": async () => ({ api: anyApi }),
    "./experience.ts": () => import("../convex/experience"),
  });
  return { t, owner: t.withIdentity({ subject: "one" }), other: t.withIdentity({ subject: "two" }) };
}

test("private records stay isolated even if approved for sharing", async () => {
  const { t, owner, other } = setup();
  await expect(t.query(api.list)).rejects.toThrow("Sign in");
  await expect(t.mutation(api.save, sample)).rejects.toThrow("Sign in");
  await owner.mutation(api.save, { ...sample, canShare: true });
  expect(await other.query(api.list)).toEqual([]);
  await other.mutation(api.remove, { key: sample.key });
  expect(await owner.query(api.list)).toHaveLength(1);
});

test("retries update one record, failed updates preserve it, consent is independent", async () => {
  const { owner } = setup();
  const client = { ...sample, kind: "client", referenceConsentDate: "2025-02-01" };
  await owner.mutation(api.save, client);
  await owner.mutation(api.save, client);
  await expect(owner.mutation(api.save, { ...client, kind: "demo" })).rejects.toThrow("client");
  await expect(owner.mutation(api.save, { ...client, referenceConsentDate: "2025-02-30" })).rejects.toThrow("date");
  const records = await owner.query(api.list);
  expect(records).toHaveLength(1);
  expect(records[0]).toMatchObject(client);
  await owner.mutation(api.save, { ...sample, kind: "client", canShare: true });
  expect((await owner.query(api.list))[0].referenceConsentDate).toBeUndefined();
  await owner.mutation(api.remove, { key: sample.key });
  await owner.mutation(api.remove, { key: sample.key });
  expect(await owner.query(api.list)).toEqual([]);
});
