import { test, expect } from "bun:test";
import { scoreOpportunity } from "../src/lib/scoring";
import { normalizeSamNotice } from "../src/lib/samgov";
import { SOURCES } from "../src/lib/sources";
import { spawnSync } from "node:child_process";

test("structured veteran set-asides require credentials", () => {
  const org={naicsCodes:[],pscCodes:[],certifications:[],exclusionKeywords:[],serviceStates:[]};
  const fit=scoreOpportunity({title:"Support",setAside:"Veteran-Owned Small Business Set-Aside"},org);
  expect(fit.factors.find(f=>f.key==="credentials").points).toBe(0);
});
test("an inaccessible SAM detail is not notice text", () => {
  expect(normalizeSamNotice({title:"Support",noticeId:"1",description:"https://api.sam.gov/noticedesc"}).description).toBeNull();
});
test("a blocked portal is not offered for unattended discovery",()=>expect(SOURCES.emma).toBeUndefined());
test("daily sync caches listings, deduplicates reminders and handles extensions",()=>{
  const run=spawnSync("node",["--import","tsx","tests/sync-fixture.mts"],{encoding:"utf8",timeout:30000});
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
},35000);
