import { createHmac } from "node:crypto";
import type { Person } from "./tokens.js";

const LIFETIME_SECONDS = 60;

/**
 * Tells the VideoLens API who a request is for:
 * `vl_mcp_<payload>.<HMAC-SHA256(secret, prefix + payload)>`, checked by
 * `backend/app/infrastructure/auth/mcp_assertions.py`. The person's own access
 * token stays here: it was issued for this server, and the MCP authorization
 * spec forbids passing it on.
 */
export function signAssertion(person: Person, secret: string, now = Date.now()): string {
  const claims = { sub: person.subject, email: person.email, exp: Math.floor(now / 1_000) + LIFETIME_SECONDS };
  const signed = `vl_mcp_${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
  return `${signed}.${createHmac("sha256", secret).update(signed).digest("base64url")}`;
}
