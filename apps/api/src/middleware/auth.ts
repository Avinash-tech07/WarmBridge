import type { NextFunction, Request, Response } from "express";
import type { AccessTokenVerifier } from "../modules/auth/cognito.js";
import { AppError } from "./errorHandler.js";
import type { RequestWithId } from "./requestId.js";

export interface AuthContext {
  userId: string;
  clientId: string;
  scopes: string[];
  accessToken: string;
}

export interface AuthenticatedRequest extends RequestWithId {
  auth?: AuthContext;
}

export function extractBearerToken(authorizationHeader?: string): string {
  if (!authorizationHeader) {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Missing Authorization Bearer token."
    );
  }

  const trimmed = authorizationHeader.trim();
  const match = /^Bearer\s+([^\s]+)$/i.exec(trimmed);
  if (!match?.[1]) {
    throw new AppError(
      401,
      "UNAUTHORIZED",
      "Invalid Authorization header format."
    );
  }

  return match[1];
}

export function requireAuth(verifier: AccessTokenVerifier) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> => {
    try {
      const token = extractBearerToken(req.header("authorization"));
      const claims = await verifier.verifyAccessToken(token);

      (req as AuthenticatedRequest).auth = {
        userId: claims.sub,
        clientId: claims.clientId,
        scopes: claims.scopes,
        accessToken: token
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}
