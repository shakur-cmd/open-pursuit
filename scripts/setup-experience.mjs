import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from "node:fs";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

const [option, project, ...extra] = process.argv.slice(2);
if (!option) {
  console.log("Local mode. Run bun run dev to start. Optional hosted library: bun run setup --convex TEAM:PROJECT (see INSTALL.md).");
  process.exit(0);
}
if (option !== "--convex" || extra.length || !/^[a-z0-9-]+:[a-z0-9-]+$/i.test(project ?? ""))
  throw Error("Usage: bun run setup --convex TEAM:PROJECT");

const file = ".env.local";
const lock = ".env.setup-lock";
const marker = "# Open Pursuit library " + project;
const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/^(CONVEX_|NEXT_PUBLIC_CONVEX_|EXPERIENCE_)/.test(name)) delete env[name];
}
const convex = (...args) => execFileSync("bunx", ["convex", ...args], { stdio: "inherit", env });

function install() {
  if (existsSync(file) && !lstatSync(file).isFile()) throw Error("Expected a regular .env.local file.");
  const initial = existsSync(file) ? readFileSync(file, "utf8") : "";
  const resuming = initial.split(/\r?\n/).includes(marker);
  if (!resuming && /CONVEX_|EXPERIENCE_|# Open Pursuit library /.test(initial))
    throw Error("Existing library configuration. Use a fresh checkout for a new library.");
  if (!resuming) appendFileSync(file, "\n" + marker + "\n", {mode: 0o600});
  chmodSync(file, 0o600);
  if (!parseEnv(initial).CONVEX_DEPLOYMENT)
    convex("deployment","create",project+":dev/library","--type","dev","--select");

  const config = parseEnv(readFileSync(file, "utf8"));
  const name = /^dev:([a-z0-9-]+)$/.exec(config.CONVEX_DEPLOYMENT ?? "")?.[1];
  if (!name || config.NEXT_PUBLIC_CONVEX_URL !== "https://"+name+".convex.cloud" ||
      (config.EXPERIENCE_TARGET && config.EXPERIENCE_TARGET !== name))
    throw Error("Deployment changed or incomplete. Check .env.local before retrying.");

  let key = config.EXPERIENCE_PRIVATE_KEY;
  if (!key) {
    if (config.EXPERIENCE_TARGET) throw Error("Restore the original signing key before retrying.");
    const { privateKey } = generateKeyPairSync("rsa",{modulusLength:2048});
    key = Buffer.from(privateKey.export({format:"pem",type:"pkcs8"})).toString("base64");
    chmodSync(file,0o600);
    appendFileSync(file,"\nEXPERIENCE_TARGET="+name+"\nEXPERIENCE_PRIVATE_KEY="+key+"\n");
  }
  const publicKey = createPublicKey(Buffer.from(key,"base64"));
  const keys = [{...publicKey.export({format:"jwk"}), kid:"local", alg:"RS256", use:"sig"}];
  const jwks = "data:application/json;base64,"+Buffer.from(JSON.stringify({keys})).toString("base64");
  const dir = mkdtempSync(join(tmpdir(),"experience-"));
  try {
    const path = join(dir,".env");
    writeFileSync(path,"EXPERIENCE_JWKS="+jwks+"\n");
    convex("env","set","--from-file",path,"--deployment",name);
    writeFileSync(path,"CONVEX_DEPLOYMENT=dev:"+name+"\n");
    convex("dev","--once","--codegen","disable","--env-file",path);
  } finally {
    rmSync(dir,{recursive:true});
  }
  console.log("Restart the local app and open /experience. Back up .env.local securely.");
}

mkdirSync(lock);
try { install(); } finally { rmdirSync(lock); }
