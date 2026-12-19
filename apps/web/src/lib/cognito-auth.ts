import {
  createCognitoAuth,
  type AuthSession,
  type CognitoAuth
} from "amazon-cognito-identity-js";
import { publicEnv, type PublicEnvConfig } from "./env";

export type CognitoErrorCode =
  | "AUTH_UNCONFIGURED"
  | "ALREADY_AUTHENTICATED"
  | "USER_NOT_CONFIRMED"
  | "PASSWORD_RESET_REQUIRED"
  | "INVALID_CREDENTIALS"
  | "INVALID_CODE"
  | "EXPIRED_CODE"
  | "EMAIL_EXISTS"
  | "INVALID_PASSWORD"
  | "RATE_LIMITED"
  | "NETWORK_ERROR"
  | "UNKNOWN_ERROR";

export class AuthServiceError extends Error {
  readonly code: CognitoErrorCode;

  constructor(code: CognitoErrorCode, message: string) {
    super(message);
    this.name = "AuthServiceError";
    this.code = code;
  }
}

export interface CognitoAuthSession {
  accessToken: string;
  expiresAtMs: number;
  username: string;
}

export interface PasswordPolicyStatus {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
  isValid: boolean;
}

export interface CognitoAuthAdapter {
  isConfigured(): boolean;
  signUp(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ userConfirmed: boolean; email: string }>;
  confirmSignUp(input: { email: string; code: string }): Promise<void>;
  resendConfirmationCode(email: string): Promise<void>;
  signIn(input: {
    email: string;
    password: string;
  }): Promise<CognitoAuthSession>;
  forgotPassword(email: string): Promise<void>;
  confirmPassword(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<void>;
  getValidSession(): Promise<CognitoAuthSession | null>;
  refreshSession?(): Promise<CognitoAuthSession | null>;
  signOut(): Promise<void> | void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmailInput(email: string): string {
  return email.trim().toLowerCase();
}

export function validateEmail(email: string): string | null {
  const normalized = normalizeEmailInput(email);
  if (!normalized || !EMAIL_PATTERN.test(normalized)) {
    return "Enter a valid email address.";
  }
  return null;
}

export function evaluatePasswordPolicy(
  password: string
): PasswordPolicyStatus {
  const minLength = password.length >= 8;
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumber = /\d/.test(password);
  const hasSpecial = /[^A-Za-z0-9\s]/.test(password);

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasNumber,
    hasSpecial,
    isValid:
      minLength && hasUppercase && hasLowercase && hasNumber && hasSpecial
  };
}

export function validateVerificationCode(rawCode: string): string | null {
  const trimmed = rawCode.trim();
  if (!/^\d{6}$/.test(trimmed)) {
    return "Enter the 6-digit verification code sent to your email.";
  }
  return null;
}

export function maskEmailForDisplay(email: string): string {
  const normalized = normalizeEmailInput(email);
  const parts = normalized.split("@");
  if (parts.length !== 2) return normalized;
  const [local, domain] = parts;
  if (!local || local.length <= 2) {
    return `${local?.[0] ?? "*"}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function mapCognitoError(
  error: unknown,
  context: "login" | "register" | "verify" | "resend" | "forgot" | "reset"
): AuthServiceError {
  if (error instanceof AuthServiceError) {
    return error;
  }

  const rawCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : typeof error === "object" && error !== null && "name" in error
        ? String((error as { name: unknown }).name)
        : "";

  const rawMessage =
    error instanceof Error ? error.message.toLowerCase() : "";

  if (
    rawCode === "NetworkError" ||
    rawMessage.includes("network") ||
    rawMessage.includes("failed to fetch")
  ) {
    return new AuthServiceError(
      "NETWORK_ERROR",
      "Unable to reach Amazon Cognito. Check your connection and try again."
    );
  }

  if (
    rawCode === "TooManyRequestsException" ||
    rawCode === "LimitExceededException"
  ) {
    return new AuthServiceError(
      "RATE_LIMITED",
      "Too many verification or sign-in attempts. Wait briefly and try again."
    );
  }

  if (rawCode === "UserAlreadyAuthenticatedException") {
    return new AuthServiceError(
      "ALREADY_AUTHENTICATED",
      "A previous session is still stored in this browser. Signing out the old session and retrying sign-in."
    );
  }

  if (rawCode === "UserNotConfirmedException") {
    return new AuthServiceError(
      "USER_NOT_CONFIRMED",
      "Confirm your email address with the 6-digit verification code before signing in."
    );
  }

  if (rawCode === "PasswordResetRequiredException") {
    return new AuthServiceError(
      "PASSWORD_RESET_REQUIRED",
      "A password reset is required for this account. Use Forgot password to set a new password."
    );
  }

  if (
    rawCode === "SignInRestartRequiredException" ||
    rawCode === "TokenRefreshException" ||
    rawCode === "UserUnAuthenticatedException"
  ) {
    return new AuthServiceError(
      "INVALID_CREDENTIALS",
      "Your previous sign-in session could not be resumed. Please sign in again."
    );
  }

  if (
    rawCode === "NotAuthorizedException" ||
    rawCode === "InvalidParameterException" ||
    (rawCode === "UserNotFoundException" && context === "login")
  ) {
    return new AuthServiceError(
      "INVALID_CREDENTIALS",
      "Incorrect email or password."
    );
  }

  if (rawCode === "UserLambdaValidationException") {
    return new AuthServiceError(
      "UNKNOWN_ERROR",
      "Sign-in verification could not be completed. Please try again."
    );
  }

  if (rawCode === "CodeMismatchException") {
    return new AuthServiceError(
      "INVALID_CODE",
      "Invalid verification code. Check the 6-digit code in your inbox and try again."
    );
  }

  if (rawCode === "ExpiredCodeException") {
    return new AuthServiceError(
      "EXPIRED_CODE",
      "This verification code has expired. Request a new 6-digit code."
    );
  }

  if (rawCode === "UsernameExistsException") {
    return new AuthServiceError(
      "EMAIL_EXISTS",
      "Unable to create account with this email. If you already registered, sign in or verify your email."
    );
  }

  if (rawCode === "InvalidPasswordException") {
    return new AuthServiceError(
      "INVALID_PASSWORD",
      "Password does not meet WarmBridge complexity requirements."
    );
  }

  if (context === "forgot") {
    return new AuthServiceError(
      "UNKNOWN_ERROR",
      "Unable to process password recovery right now. Try again shortly."
    );
  }

  return new AuthServiceError(
    "UNKNOWN_ERROR",
    "Authentication request could not be completed. Please try again."
  );
}

function toSessionSnapshot(
  session: AuthSession,
  fallbackUsername: string
): CognitoAuthSession | null {
  const accessJwt = session.tokens?.accessToken;
  if (!accessJwt) {
    return null;
  }

  const accessToken = accessJwt.toString();
  const expSeconds =
    typeof accessJwt.payload.exp === "number" ? accessJwt.payload.exp : 0;
  const expiresAtMs = expSeconds * 1000;

  if (!accessToken || expiresAtMs <= Date.now()) {
    return null;
  }

  return {
    accessToken,
    expiresAtMs,
    username: session.userSub ?? fallbackUsername
  };
}

type CognitoTokenStorage = NonNullable<
  Parameters<typeof createCognitoAuth>[0]["tokenStorage"]
>;

/**
 * Resolves browser localStorage dynamically at read/write time so SSR module
 * initialization never permanently locks the singleton onto an in-memory store.
 */
function createDynamicBrowserTokenStorage(): CognitoTokenStorage {
  const memoryFallback = new Map<string, string>();
  return {
    async getItem(key: string) {
      if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
        try {
          return window.localStorage.getItem(key);
        } catch {
          return memoryFallback.get(key) ?? null;
        }
      }
      return memoryFallback.get(key) ?? null;
    },
    async setItem(key: string, value: string) {
      if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
        try {
          window.localStorage.setItem(key, value);
          return;
        } catch {
          // Fallback if storage quota or privacy mode blocks localStorage.
        }
      }
      memoryFallback.set(key, value);
    },
    async removeItem(key: string) {
      if (typeof window !== "undefined" && typeof window.localStorage !== "undefined") {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore storage removal errors.
        }
      }
      memoryFallback.delete(key);
    }
  };
}

function clearCognitoLocalStorageKeys(clientId?: string): void {
  if (
    !clientId ||
    typeof window === "undefined" ||
    typeof window.localStorage === "undefined"
  ) {
    return;
  }

  try {
    const prefix = `CognitoIdentityServiceProvider.${clientId}.`;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage cleanup errors in restricted browser environments.
  }
}

export class AmazonCognitoAuthAdapter implements CognitoAuthAdapter {
  private readonly client: CognitoAuth | null;
  private readonly clientId?: string;

  constructor(config: PublicEnvConfig = publicEnv) {
    if (
      config.isCognitoConfigured &&
      config.cognitoUserPoolId &&
      config.cognitoClientId
    ) {
      this.clientId = config.cognitoClientId;
      this.client = createCognitoAuth({
        userPoolId: config.cognitoUserPoolId,
        clientId: config.cognitoClientId,
        region: config.awsRegion,
        tokenStorage: createDynamicBrowserTokenStorage()
      });
    } else {
      this.client = null;
    }
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  private requireClient(): CognitoAuth {
    if (!this.client) {
      throw new AuthServiceError(
        "AUTH_UNCONFIGURED",
        "Amazon Cognito is not configured in frontend environment variables."
      );
    }
    return this.client;
  }

  async signUp(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ userConfirmed: boolean; email: string }> {
    const client = this.requireClient();
    const normalizedEmail = normalizeEmailInput(input.email);

    try {
      const output = await client.signUp({
        username: normalizedEmail,
        password: input.password,
        options: {
          userAttributes: {
            email: normalizedEmail,
            name: input.name.trim()
          }
        }
      });

      return {
        userConfirmed: output.isSignUpComplete,
        email: normalizedEmail
      };
    } catch (error) {
      throw mapCognitoError(error, "register");
    }
  }

  async confirmSignUp(input: { email: string; code: string }): Promise<void> {
    const client = this.requireClient();

    try {
      await client.confirmSignUp({
        username: normalizeEmailInput(input.email),
        confirmationCode: input.code.trim()
      });
    } catch (error) {
      throw mapCognitoError(error, "verify");
    }
  }

  async resendConfirmationCode(email: string): Promise<void> {
    const client = this.requireClient();

    try {
      await client.resendSignUpCode({
        username: normalizeEmailInput(email)
      });
    } catch (error) {
      throw mapCognitoError(error, "resend");
    }
  }

  private async clearExistingSessionIfAny(client: CognitoAuth): Promise<void> {
    try {
      await client.signOut();
    } catch {
      // Ignore network/storage failures during stale session cleanup.
    }
    clearCognitoLocalStorageKeys(this.clientId);
  }

  private async executeSignIn(
    client: CognitoAuth,
    normalizedEmail: string,
    password: string
  ): Promise<CognitoAuthSession> {
    const output = await client.signIn({
      username: normalizedEmail,
      password
    });

    if (!output.isSignedIn) {
      if (output.nextStep.signInStep === "CONFIRM_SIGN_UP") {
        throw new AuthServiceError(
          "USER_NOT_CONFIRMED",
          "Confirm your email address with the 6-digit verification code before signing in."
        );
      }

      if (output.nextStep.signInStep === "RESET_PASSWORD") {
        throw new AuthServiceError(
          "PASSWORD_RESET_REQUIRED",
          "A password reset is required for this account. Use Forgot password to set a new password."
        );
      }

      if (
        output.nextStep.signInStep ===
        "CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED"
      ) {
        throw new AuthServiceError(
          "INVALID_PASSWORD",
          "Account requires a password update before signing in."
        );
      }

      throw new AuthServiceError(
        "INVALID_CREDENTIALS",
        "Additional sign-in challenge is not supported."
      );
    }

    const authSession = await client.fetchAuthSession();
    const snapshot = toSessionSnapshot(authSession, normalizedEmail);
    if (!snapshot) {
      throw new AuthServiceError(
        "INVALID_CREDENTIALS",
        "Cognito returned an expired or missing access token."
      );
    }
    return snapshot;
  }

  async signIn(input: {
    email: string;
    password: string;
  }): Promise<CognitoAuthSession> {
    const client = this.requireClient();
    const normalizedEmail = normalizeEmailInput(input.email);

    try {
      // Clear any lingering browser Cognito session so retrying login never throws
      // UserAlreadyAuthenticatedException.
      try {
        const existingUser = await client.getCurrentUser();
        if (existingUser?.username) {
          await this.clearExistingSessionIfAny(client);
        }
      } catch {
        // No cached current user; proceed cleanly.
      }

      return await this.executeSignIn(client, normalizedEmail, input.password);
    } catch (error) {
      const errorName =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { name: unknown }).name)
          : "";
      if (
        errorName === "UserAlreadyAuthenticatedException" ||
        errorName === "SignInRestartRequiredException"
      ) {
        await this.clearExistingSessionIfAny(client);
        try {
          return await this.executeSignIn(
            client,
            normalizedEmail,
            input.password
          );
        } catch (retryError) {
          throw mapCognitoError(retryError, "login");
        }
      }
      throw mapCognitoError(error, "login");
    }
  }

  async forgotPassword(email: string): Promise<void> {
    const client = this.requireClient();

    try {
      await client.resetPassword({
        username: normalizeEmailInput(email)
      });
    } catch (error) {
      const rawName =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { name: unknown }).name)
          : "";
      // Prevent email enumeration when Cognito reports UserNotFoundException.
      if (rawName === "UserNotFoundException") {
        return;
      }
      throw mapCognitoError(error, "forgot");
    }
  }

  async confirmPassword(input: {
    email: string;
    code: string;
    newPassword: string;
  }): Promise<void> {
    const client = this.requireClient();

    try {
      await client.confirmResetPassword({
        username: normalizeEmailInput(input.email),
        confirmationCode: input.code.trim(),
        newPassword: input.newPassword
      });
    } catch (error) {
      throw mapCognitoError(error, "reset");
    }
  }

  async refreshSession(): Promise<CognitoAuthSession | null> {
    if (!this.client) {
      return null;
    }

    try {
      const refreshed = await this.client.fetchAuthSession({
        forceRefresh: true
      });
      return toSessionSnapshot(refreshed, "cognito-user");
    } catch (error) {
      const mapped = mapCognitoError(error, "login");
      if (mapped.code === "NETWORK_ERROR") {
        throw mapped;
      }
      return null;
    }
  }

  async getValidSession(): Promise<CognitoAuthSession | null> {
    if (!this.client) {
      return null;
    }

    try {
      const session = await this.client.fetchAuthSession();
      const snapshot = toSessionSnapshot(session, "cognito-user");
      if (snapshot && snapshot.expiresAtMs > Date.now() + 5000) {
        return snapshot;
      }
      // Attempt explicit refresh if cached token is missing or near expiry.
      const refreshed = await this.refreshSession();
      return refreshed ?? snapshot;
    } catch (error) {
      const mapped = mapCognitoError(error, "login");
      if (mapped.code === "NETWORK_ERROR") {
        throw mapped;
      }
      return this.refreshSession();
    }
  }

  async signOut(): Promise<void> {
    if (!this.client) {
      clearCognitoLocalStorageKeys(this.clientId);
      return;
    }
    try {
      await this.client.signOut();
    } catch {
      // Ignore client storage cleanup errors during local sign-out.
    } finally {
      clearCognitoLocalStorageKeys(this.clientId);
    }
  }
}

export const defaultCognitoAuthAdapter = new AmazonCognitoAuthAdapter();
