import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, createPublicKey } from "node:crypto";
import { readFileSync, appendFileSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";

const file = ".env.local";
const env = readFileSync(file, "utf8");
if (!/^CONVEX_DEPLOYMENT=/m.test(env) || /CONVEX_EXPERIENCE_JWT/.test(env))
  throw Error("Select a fresh dedicated deployment first. Existing credentials are never replaced.");
const existing = env.match(/^EXPERIENCE_PRIVATE_KEY=(.+)$/m)?.[1];
const {privateKey,publicKey} = existing ? {privateKey:null,publicKey:createPublicKey(Buffer.from(existing,"base64"))} : generateKeyPairSync("rsa",{modulusLength:2048});
const keys = [{...publicKey.export({format:"jwk"}),kid:"local",alg:"RS256",use:"sig"}];
const jwks = "data:application/json;base64,"+Buffer.from(JSON.stringify({keys})).toString("base64");
chmodSync(file,0o600);
if(privateKey) appendFileSync(file,"\nEXPERIENCE_PRIVATE_KEY="+Buffer.from(privateKey.export({format:"pem",type:"pkcs8"})).toString("base64")+"\n");
const dir = mkdtempSync(join(tmpdir(),"experience-"));
try {
  const path = join(dir,".env");
  writeFileSync(path,"EXPERIENCE_JWKS="+jwks+"\n");
  execFileSync("bunx",["convex","env","set","--from-file",path]);
} finally {
  rmSync(dir,{recursive:true});
}
