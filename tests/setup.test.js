import { createPublicKey, verify } from "node:crypto";
import { parseEnv } from "node:util";
import { experienceToken } from "../src/lib/experience-token";
import { test, expect } from "bun:test";
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

function fixture(check) {
  const cwd = mkdtempSync(join(tmpdir(),"library-install-"));
  try {
    writeFileSync(join(cwd,"bunx"), `#!/bin/sh
echo "$@" >> calls
case "$2" in
 deployment) printf 'CONVEX_DEPLOYMENT=dev:fixture-123\\nNEXT_PUBLIC_CONVEX_URL=https://fixture-123.convex.cloud\\n' >> .env.local;;
 env) cp "$5" public-key;;
 dev) if test -e fail; then exit 1; fi;;
esac
`,{mode:0o700});
    const run = (...args) => spawnSync("node",[resolve("scripts/setup-experience.mjs"),...args],{
      cwd,env:{PATH:cwd+":"+process.env.PATH},encoding:"utf8"
    });
    check(run, name=>readFileSync(join(cwd,name),"utf8"), name=>join(cwd,name));
  } finally { rmSync(cwd,{recursive:true}); }
}

test("a local install does not touch credentials or start Convex",()=>fixture((run,_,file)=>{
  expect(run().status).toBe(0);
  expect(existsSync(file("calls"))).toBe(false);
  expect(existsSync(file(".env.local"))).toBe(false);
}));

test("library setup retries on the original deployment with the original key",()=>fixture((run,read,file)=>{
  const setup=()=>run("--convex","team:example");
  writeFileSync(file("fail"),"");
  expect(setup().status).not.toBe(0);
  const config=read(".env.local");
  expect(config).toContain("EXPERIENCE_PRIVATE_KEY=");
  expect(statSync(file(".env.local")).mode & 0o077).toBe(0);
  expect(read("public-key")).toStartWith("EXPERIENCE_JWKS=");
  const {NEXT_PUBLIC_CONVEX_URL,EXPERIENCE_PRIVATE_KEY} = parseEnv(config);
  const [header,payload,signature] = experienceToken(NEXT_PUBLIC_CONVEX_URL, EXPERIENCE_PRIVATE_KEY).split(".");
  const keys = JSON.parse(Buffer.from(read("public-key").split(",")[1],"base64")).keys;
  expect(keys[0].d).toBeUndefined();
  const key = createPublicKey({key:keys[0],format:"jwk"});
  expect(verify("RSA-SHA256",Buffer.from(header+"."+payload),key,Buffer.from(signature,"base64url"))).toBe(true);
  rmSync(file("fail"));
  const result=setup();
  expect(result.status,result.stderr).toBe(0);
  expect(read(".env.local")).toBe(config);
  expect(read("calls").match(/deployment create/g)).toHaveLength(1);
  const before=read("calls");
  expect(run("--convex","team:elsewhere").status).not.toBe(0);
  expect(read("calls")).toBe(before);
}));

test("a pre-existing deployment is never adopted",()=>fixture((run,read,file)=>{
  const config="CONVEX_DEPLOYMENT=prod:other\n";
  writeFileSync(file(".env.local"),config);
  expect(run("--convex","team:example").status).not.toBe(0);
  expect(read(".env.local")).toBe(config);
  expect(existsSync(file("calls"))).toBe(false);
}));
