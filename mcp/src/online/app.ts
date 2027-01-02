import {
  type AuthInfo,
  createMcpHandler,
  getOAuthProtectedResourceMetadataUrl,
  hostHeaderValidationResponse,
  originValidationResponse,
  requireBearerAuth,
} from "@modelcontextprotocol/server";
import { UndeliveredStarts, VideoLensClient } from "../client.js";
import { createServer } from "../tools.js";
import { signAssertion } from "./assertion.js";
import type { OnlineConfig } from "./config.js";
import { AccessTokenVerifier, type Person } from "./tokens.js";

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_PEOPLE_REMEMBERED = 1_000;

/** The online server: one HTTP request in, one answer out, nothing kept between them but retry keys. */
export function createApp(config: OnlineConfig): (request: Request) => Promise<Response> {
  const metadataUrl = getOAuthProtectedResourceMetadataUrl(config.resource);
  // RFC 9728. The second path is where clients look when they ignore the first.
  const metadataPaths = new Set([new URL(metadataUrl).pathname, "/.well-known/oauth-protected-resource"]);
  const metadata = {
    resource: config.resource.href,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: ["email"],
    resource_name: "VideoLens",
  };

  const authenticate = requireBearerAuth({
    verifier: new AccessTokenVerifier(config.issuer, config.resource),
    expectedResource: config.resource,
    resourceMetadataUrl: metadataUrl,
  });
  const starts = new StartsByPerson();

  // A new server and client for every request, holding that request's person
  // only, so two people can never share one.
  const mcp = createMcpHandler(
    ({ authInfo }) => {
      const person = personOf(authInfo);
      const client = new VideoLensClient(
        {
          baseUrl: config.apiBaseUrl,
          headers: () => ({ Authorization: `Bearer ${signAssertion(person, config.serviceSecret)}` }),
          refusedMessage: "VideoLens couldn't confirm your account. Disconnect VideoLens, connect it again, then retry.",
        },
        starts.of(person.subject),
      );
      return createServer({ client, waitSeconds: config.waitSeconds, online: true });
    },
    { maxRequestBodySize: MAX_BODY_BYTES, onerror: (err) => console.error(`mcp request failed: ${err.name}`) },
  );

  return async (request) => {
    const { pathname } = new URL(request.url);
    if (pathname === "/health") return Response.json({ status: "ok" });
    if (metadataPaths.has(pathname)) {
      return request.method === "GET"
        ? Response.json(metadata, { headers: { "cache-control": "public, max-age=300" } })
        : new Response(null, { status: 405, headers: { allow: "GET" } });
    }
    if (pathname !== config.resource.pathname) return new Response("Not found", { status: 404 });

    const misdirected =
      hostHeaderValidationResponse(request, [config.resource.hostname]) ??
      originValidationResponse(request, [config.resource.hostname, "claude.ai", "claude.com"]);
    if (misdirected) return misdirected;

    const auth = await authenticate(request);
    return auth instanceof Response ? auth : mcp.fetch(request, { authInfo: auth });
  };
}

function personOf(auth: AuthInfo | undefined): Person {
  const person = auth?.extra?.person as Person | undefined;
  if (!person?.subject) throw new Error("No verified person on this request.");
  return person;
}

class StartsByPerson {
  private readonly people = new Map<string, UndeliveredStarts>();

  of(subject: string): UndeliveredStarts {
    const starts = this.people.get(subject) ?? new UndeliveredStarts();
    // Most recently seen last, so the first is the one to forget.
    this.people.delete(subject);
    this.people.set(subject, starts);
    if (this.people.size > MAX_PEOPLE_REMEMBERED) this.people.delete(this.people.keys().next().value!);
    return starts;
  }
}
