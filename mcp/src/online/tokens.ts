import { type AuthInfo, OAuthError, OAuthErrorCode, type OAuthTokenVerifier } from "@modelcontextprotocol/server";
import { createRemoteJWKSet, errors, jwtVerify } from "jose";

/** Who an access token was issued for. */
export interface Person {
  subject: string;
  email?: string;
}

/**
 * Accepts only access tokens the sign-in service issued for this server: its
 * signature, issuer and expiry, this server's address as the audience, and a
 * `client_id`, which only tokens given to a connected app carry. A person's
 * own website session has neither and is refused.
 */
export class AccessTokenVerifier implements OAuthTokenVerifier {
  private readonly keys;

  constructor(
    private readonly issuer: string,
    private readonly resource: URL,
  ) {
    this.keys = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const { payload } = await jwtVerify(token, this.keys, {
      issuer: this.issuer,
      audience: this.resource.href,
      algorithms: ["ES256", "RS256"],
      requiredClaims: ["sub", "exp", "iat", "client_id"],
    }).catch((err: unknown) => {
      throw refusal(err);
    });
    const { sub, client_id, email } = payload;
    if (!sub || typeof client_id !== "string" || !client_id) throw invalid();
    if (payload.role !== "authenticated" || payload.is_anonymous === true) throw invalid();

    const person: Person = { subject: sub, ...(typeof email === "string" && email && { email }) };
    return {
      token,
      clientId: client_id,
      scopes: [],
      expiresAt: payload.exp,
      resource: this.resource,
      extra: { person },
    };
  }
}

function invalid(): OAuthError {
  return new OAuthError(OAuthErrorCode.InvalidToken, "This access token isn't valid for VideoLens.");
}

/** A token that may be fine must not be a 401 while the signing keys can't be had: that would sign the person out. */
function refusal(err: unknown): OAuthError {
  const keysUnavailable =
    !(err instanceof errors.JOSEError) || err.code === "ERR_JOSE_GENERIC" || err instanceof errors.JWKSTimeout;
  return keysUnavailable
    ? new OAuthError(OAuthErrorCode.ServerError, "Sign-in is unavailable right now. Try again in a moment.")
    : invalid();
}
