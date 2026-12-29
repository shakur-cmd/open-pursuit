import { sign } from "node:crypto";

export function experienceToken(url: string, key: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const header = encode({alg:"RS256", kid:"local", typ:"JWT"});
  const payload = encode({iss:url, aud:"experience", sub:"operator", iat:now, exp:now+300});
  const data = header + "." + payload;
  return data + "." + sign("RSA-SHA256", Buffer.from(data), Buffer.from(key,"base64")).toString("base64url");
}
