import "dotenv/config";

export interface ApiEnv {
  nodeEnv: string;
  port: number;
  allowedOrigins: string[];
  awsRegion: string;
  cognitoUserPoolId?: string;
  cognitoClientId?: string;
  dynamoDbTableName?: string;
  uploadBucketName?: string;
  ssmParamPrefix?: string;
  locationPlacesEnabled?: boolean;
  inviteHmacSecret?: string;
  otpHmacSecret?: string;
  razorpayKeyId?: string;
  razorpayKeySecret?: string;
  razorpayWebhookSecret?: string;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`Invalid PORT value: ${raw}`);
  }
  return parsed;
}

function parseAllowedOrigins(raw: string | undefined): string[] {
  const value = raw?.trim() || "http://localhost:3000";
  return value
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function parseConfiguredValue(raw: string | undefined): string | undefined {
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

export function parseRazorpayKeyId(raw: string | undefined): string | undefined {
  const value = parseConfiguredValue(raw);
  if (!value) return undefined;
  if (value.startsWith("rzp_live_")) {
    throw new Error("Live-mode Razorpay keys are strictly forbidden; configure Test Mode (rzp_test_...) only.");
  }
  return value;
}

function parseCognitoUserPoolId(raw: string | undefined): string | undefined {
  const value = parseConfiguredValue(raw);
  if (!value) return undefined;
  if (!/^[a-z0-9-]+_[A-Za-z0-9]+$/.test(value)) {
    throw new Error("Invalid COGNITO_USER_POOL_ID format.");
  }
  return value;
}

export function loadEnv(): ApiEnv {
  return {
    nodeEnv: process.env.NODE_ENV?.trim() || "development",
    port: parsePort(process.env.PORT, 4000),
    allowedOrigins: parseAllowedOrigins(process.env.APP_ORIGIN),
    awsRegion: process.env.AWS_REGION?.trim() || "ap-south-1",
    cognitoUserPoolId: parseCognitoUserPoolId(process.env.COGNITO_USER_POOL_ID),
    cognitoClientId: parseConfiguredValue(process.env.COGNITO_CLIENT_ID),
    dynamoDbTableName: parseConfiguredValue(process.env.DYNAMODB_TABLE_NAME),
    uploadBucketName: parseConfiguredValue(process.env.UPLOAD_BUCKET_NAME),
    ssmParamPrefix: parseConfiguredValue(process.env.SSM_PARAM_PREFIX),
    locationPlacesEnabled:
      process.env.LOCATION_PLACES_ENABLED?.trim().toLowerCase() === "true",
    inviteHmacSecret: parseConfiguredValue(process.env.INVITE_HMAC_SECRET),
    otpHmacSecret: parseConfiguredValue(process.env.OTP_HMAC_SECRET),
    razorpayKeyId: parseRazorpayKeyId(process.env.RAZORPAY_KEY_ID),
    razorpayKeySecret: parseConfiguredValue(process.env.RAZORPAY_KEY_SECRET),
    razorpayWebhookSecret: parseConfiguredValue(
      process.env.RAZORPAY_WEBHOOK_SECRET
    )
  };
}
