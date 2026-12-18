import {
  CognitoIdentityProviderClient,
  GetUserCommand
} from "@aws-sdk/client-cognito-identity-provider";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import type { JwksCache } from "aws-jwt-verify/jwk";
import type { ApiEnv } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface VerifiedAccessToken {
  sub: string;
  clientId: string;
  tokenUse: "access";
  scopes: string[];
  username?: string;
}

export interface CognitoUserAttributes {
  sub: string;
  email?: string;
  emailVerified: boolean;
  name?: string;
  phone?: string;
}

export interface AccessTokenVerifier {
  verifyAccessToken(token: string): Promise<VerifiedAccessToken>;
}

export interface CognitoProfileFetcher {
  getUserByAccessToken(accessToken: string): Promise<CognitoUserAttributes>;
}

export interface AuthDependencies {
  verifier: AccessTokenVerifier;
  profileFetcher: CognitoProfileFetcher;
}

function parseScopes(scopeClaim: unknown): string[] {
  if (typeof scopeClaim !== "string") return [];
  return scopeClaim
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export class AwsCognitoAccessTokenVerifier implements AccessTokenVerifier {
  private readonly verifier: ReturnType<
    typeof CognitoJwtVerifier.create<{
      userPoolId: string;
      tokenUse: "access";
      clientId: string;
    }>
  >;

  constructor(params: {
    userPoolId: string;
    clientId: string;
    jwksCache?: JwksCache;
  }) {
    this.verifier = CognitoJwtVerifier.create(
      {
        userPoolId: params.userPoolId,
        tokenUse: "access",
        clientId: params.clientId
      },
      params.jwksCache ? { jwksCache: params.jwksCache } : undefined
    );
  }

  async verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
    try {
      const payload = await this.verifier.verify(token);
      if (
        payload.token_use !== "access" ||
        typeof payload.sub !== "string" ||
        payload.sub.length === 0 ||
        typeof payload.client_id !== "string"
      ) {
        throw new AppError(
          401,
          "UNAUTHORIZED",
          "Invalid or expired access token."
        );
      }

      return {
        sub: payload.sub,
        clientId: payload.client_id,
        tokenUse: "access",
        scopes: parseScopes(payload.scope),
        username:
          typeof payload.username === "string" ? payload.username : undefined
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(
        401,
        "UNAUTHORIZED",
        "Invalid or expired access token."
      );
    }
  }
}

export class AwsCognitoProfileFetcher implements CognitoProfileFetcher {
  private readonly client: CognitoIdentityProviderClient;

  constructor(region: string) {
    this.client = new CognitoIdentityProviderClient({ region });
  }

  async getUserByAccessToken(
    accessToken: string
  ): Promise<CognitoUserAttributes> {
    try {
      const response = await this.client.send(
        new GetUserCommand({ AccessToken: accessToken })
      );

      const attributes = new Map<string, string>();
      for (const attr of response.UserAttributes ?? []) {
        if (attr.Name && typeof attr.Value === "string") {
          attributes.set(attr.Name, attr.Value);
        }
      }

      const sub = attributes.get("sub")?.trim() || response.Username?.trim();
      if (!sub) {
        throw new AppError(
          401,
          "UNAUTHORIZED",
          "Cognito identity attributes could not be verified."
        );
      }

      return {
        sub,
        email: attributes.get("email")?.trim(),
        emailVerified: attributes.get("email_verified") === "true",
        name: attributes.get("name")?.trim(),
        phone: attributes.get("phone_number")?.trim()
      };
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      const errorName =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { name: unknown }).name)
          : "";

      if (
        errorName === "NotAuthorizedException" ||
        errorName === "UserNotFoundException"
      ) {
        throw new AppError(
          401,
          "UNAUTHORIZED",
          "Cognito access token rejected."
        );
      }

      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Failed to retrieve verified user attributes."
      );
    }
  }
}

/**
 * Fail-closed Cognito dependencies when COGNITO_USER_POOL_ID or COGNITO_CLIENT_ID
 * are missing or still set to placeholders. Keeps GET /health operational while
 * denying every authenticated endpoint cleanly.
 */
export function createFailClosedAuthDependencies(): AuthDependencies {
  return {
    verifier: {
      async verifyAccessToken() {
        throw new AppError(
          401,
          "UNAUTHORIZED",
          "Authentication service is not configured."
        );
      }
    },
    profileFetcher: {
      async getUserByAccessToken() {
        throw new AppError(
          500,
          "INTERNAL_ERROR",
          "Authentication service is not configured."
        );
      }
    }
  };
}

export function createAuthDependencies(env: ApiEnv): AuthDependencies {
  if (!env.cognitoUserPoolId || !env.cognitoClientId) {
    return createFailClosedAuthDependencies();
  }

  return {
    verifier: new AwsCognitoAccessTokenVerifier({
      userPoolId: env.cognitoUserPoolId,
      clientId: env.cognitoClientId
    }),
    profileFetcher: new AwsCognitoProfileFetcher(env.awsRegion)
  };
}
