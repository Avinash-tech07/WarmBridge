export interface PublicEnvConfig {
  apiBaseUrl: string;
  awsRegion: string;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  isCognitoConfigured: boolean;
}

export function normalizeApiBaseUrl(rawUrl?: string): string {
  const trimmed = rawUrl?.trim();
  const base = trimmed && trimmed.length > 0 ? trimmed : "http://localhost:4000";
  return base.replace(/\/+$/, "");
}

function parseConfiguredPublicValue(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value || value.startsWith("replace-with-")) {
    return undefined;
  }
  return value;
}

function parseCognitoUserPoolId(raw?: string): string | undefined {
  const value = parseConfiguredPublicValue(raw);
  if (!value) return undefined;
  if (!/^[a-z0-9-]+_[A-Za-z0-9]+$/.test(value)) {
    return undefined;
  }
  return value;
}

export function resolvePublicEnv(
  envSource: Record<string, string | undefined> = {
    NEXT_PUBLIC_API_BASE_URL: process.env.NEXT_PUBLIC_API_BASE_URL,
    NEXT_PUBLIC_AWS_REGION: process.env.NEXT_PUBLIC_AWS_REGION,
    NEXT_PUBLIC_COGNITO_USER_POOL_ID:
      process.env.NEXT_PUBLIC_COGNITO_USER_POOL_ID,
    NEXT_PUBLIC_COGNITO_CLIENT_ID: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID
  }
): PublicEnvConfig {
  const cognitoUserPoolId = parseCognitoUserPoolId(
    envSource.NEXT_PUBLIC_COGNITO_USER_POOL_ID
  );
  const cognitoClientId = parseConfiguredPublicValue(
    envSource.NEXT_PUBLIC_COGNITO_CLIENT_ID
  );

  return {
    apiBaseUrl: normalizeApiBaseUrl(envSource.NEXT_PUBLIC_API_BASE_URL),
    awsRegion:
      parseConfiguredPublicValue(envSource.NEXT_PUBLIC_AWS_REGION) ??
      "ap-south-1",
    cognitoUserPoolId,
    cognitoClientId,
    isCognitoConfigured: Boolean(cognitoUserPoolId && cognitoClientId)
  };
}

export const publicEnv: PublicEnvConfig = resolvePublicEnv();
