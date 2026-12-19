export interface PublicEnvConfig {
  apiBaseUrl: string;
  isApiConfigured?: boolean;
  awsRegion: string;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  isCognitoConfigured: boolean;
  razorpayKeyId?: string;
  isRazorpayConfigured?: boolean;
}

function parseConfiguredPublicValue(raw?: string): string | undefined {
  const value = raw?.trim();
  if (
    !value ||
    value.startsWith("replace-with-") ||
    value === "rzp_test_replace_me"
  ) {
    return undefined;
  }
  return value;
}

export function normalizeApiBaseUrl(
  rawUrl?: string,
  options?: { nodeEnv?: string }
): string {
  const configured = parseConfiguredPublicValue(rawUrl);
  if (configured) {
    return configured.replace(/\/+$/, "");
  }

  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv === "production") {
    return "";
  }

  return "http://localhost:4000";
}

function parseRazorpayTestKeyId(raw?: string): string | undefined {
  const value = parseConfiguredPublicValue(raw);
  if (!value || !value.startsWith("rzp_test_")) {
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
    NEXT_PUBLIC_COGNITO_CLIENT_ID: process.env.NEXT_PUBLIC_COGNITO_CLIENT_ID,
    NEXT_PUBLIC_RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID
  },
  options?: { nodeEnv?: string }
): PublicEnvConfig {
  const apiBaseUrl = normalizeApiBaseUrl(
    envSource.NEXT_PUBLIC_API_BASE_URL,
    options
  );
  const cognitoUserPoolId = parseCognitoUserPoolId(
    envSource.NEXT_PUBLIC_COGNITO_USER_POOL_ID
  );
  const cognitoClientId = parseConfiguredPublicValue(
    envSource.NEXT_PUBLIC_COGNITO_CLIENT_ID
  );
  const razorpayKeyId = parseRazorpayTestKeyId(
    envSource.NEXT_PUBLIC_RAZORPAY_KEY_ID
  );

  return {
    apiBaseUrl,
    isApiConfigured: Boolean(apiBaseUrl),
    awsRegion:
      parseConfiguredPublicValue(envSource.NEXT_PUBLIC_AWS_REGION) ??
      "ap-south-1",
    cognitoUserPoolId,
    cognitoClientId,
    isCognitoConfigured: Boolean(cognitoUserPoolId && cognitoClientId),
    razorpayKeyId,
    isRazorpayConfigured: Boolean(razorpayKeyId)
  };
}

export const publicEnv: PublicEnvConfig = resolvePublicEnv();
