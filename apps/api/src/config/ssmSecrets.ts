import {
  GetParametersByPathCommand,
  SSMClient,
  type Parameter
} from "@aws-sdk/client-ssm";
import { parseRazorpayKeyId, type ApiEnv } from "./env.js";

export interface SsmParameterReader {
  getParametersByPath(prefix: string): Promise<Parameter[]>;
}

const SSM_KEY_MAP = {
  "invite-hmac-secret": "inviteHmacSecret",
  "otp-hmac-secret": "otpHmacSecret",
  "razorpay-key-id": "razorpayKeyId",
  "razorpay-key-secret": "razorpayKeySecret",
  "razorpay-webhook-secret": "razorpayWebhookSecret"
} as const;

function cleanSsmSecretValue(raw: string | undefined): string | undefined {
  const val = raw?.trim();
  if (
    !val ||
    val.startsWith("replace-with-") ||
    val === "rzp_test_replace_me"
  ) {
    return undefined;
  }
  return val;
}

export function createAwsSsmParameterReader(region: string): SsmParameterReader {
  const client = new SSMClient({ region });
  return {
    async getParametersByPath(prefix: string): Promise<Parameter[]> {
      const normalizedPrefix = prefix.replace(/\/+$/, "");
      const collected: Parameter[] = [];
      let nextToken: string | undefined;

      do {
        const res = await client.send(
          new GetParametersByPathCommand({
            Path: normalizedPrefix,
            Recursive: false,
            WithDecryption: true,
            NextToken: nextToken
          })
        );
        if (res.Parameters) {
          collected.push(...res.Parameters);
        }
        nextToken = res.NextToken;
      } while (nextToken);

      return collected;
    }
  };
}

/**
 * Resolves Standard SSM SecureString parameters once during Lambda cold start.
 * Explicit environment variables keep precedence; missing optional SSM params
 * do not throw here so GET /health stays operational and protected endpoints
 * continue to fail closed at request time.
 */
export async function resolveRuntimeSecretsFromSsm(params: {
  env: ApiEnv;
  reader?: SsmParameterReader;
}): Promise<ApiEnv> {
  const { env } = params;
  if (!env.ssmParamPrefix) {
    return env;
  }

  const normalizedPrefix = env.ssmParamPrefix.replace(/\/+$/, "");
  const reader = params.reader ?? createAwsSsmParameterReader(env.awsRegion);

  const parameters = await reader.getParametersByPath(normalizedPrefix);
  const byLeafName = new Map<string, string>();
  for (const param of parameters) {
    if (!param.Name || typeof param.Value !== "string") continue;
    const leaf = param.Name.slice(normalizedPrefix.length).replace(/^\/+/, "");
    const cleaned = cleanSsmSecretValue(param.Value);
    if (leaf && cleaned) {
      byLeafName.set(leaf, cleaned);
    }
  }

  return {
    ...env,
    inviteHmacSecret:
      env.inviteHmacSecret ?? byLeafName.get("invite-hmac-secret"),
    otpHmacSecret: env.otpHmacSecret ?? byLeafName.get("otp-hmac-secret"),
    razorpayKeyId:
      env.razorpayKeyId ??
      parseRazorpayKeyId(byLeafName.get("razorpay-key-id")),
    razorpayKeySecret:
      env.razorpayKeySecret ?? byLeafName.get("razorpay-key-secret"),
    razorpayWebhookSecret:
      env.razorpayWebhookSecret ?? byLeafName.get("razorpay-webhook-secret")
  };
}

export { SSM_KEY_MAP };
