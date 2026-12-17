import "dotenv/config";

export interface ApiEnv {
  nodeEnv: string;
  port: number;
  allowedOrigins: string[];
  awsRegion: string;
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

export function loadEnv(): ApiEnv {
  return {
    nodeEnv: process.env.NODE_ENV?.trim() || "development",
    port: parsePort(process.env.PORT, 4000),
    allowedOrigins: parseAllowedOrigins(process.env.APP_ORIGIN),
    awsRegion: process.env.AWS_REGION?.trim() || "ap-south-1"
  };
}
