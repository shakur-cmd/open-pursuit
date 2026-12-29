import type { AuthConfig } from "convex/server";

export default {
  providers: [{
    type: "customJwt",
    issuer: process.env.CONVEX_CLOUD_URL!,
    applicationID: "experience",
    algorithm: "RS256",
    jwks: process.env.EXPERIENCE_JWKS!,
  }],
} satisfies AuthConfig;
