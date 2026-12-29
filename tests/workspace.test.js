import {test,expect} from "bun:test";
test("workspace mutations stay inside the selected entity and preserve edits", async () => {
  const run = Bun.spawn([process.execPath,"tests/workspace-check.js"],{stderr:"pipe"});
  const errors = await new Response(run.stderr).text();
  expect(await run.exited, errors).toBe(0);
},30000);
