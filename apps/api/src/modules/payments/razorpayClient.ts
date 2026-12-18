import { createHmac, timingSafeEqual } from "node:crypto";
import type { ApiEnv } from "../../config/env.js";
import { AppError } from "../../middleware/errorHandler.js";

export interface RazorpayProviderOrder {
  id: string;
  amount: number;
  currency: "INR";
  receipt: string;
  status: string;
}

export interface RazorpayProviderPayment {
  id: string;
  order_id: string;
  amount: number;
  currency: string;
  status: string;
  captured?: boolean;
  error_description?: string;
}

export interface RazorpayClient {
  isCheckoutConfigured(): boolean;
  isWebhookConfigured(): boolean;
  getPublicKeyId(): string | undefined;
  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<RazorpayProviderOrder>;
  fetchPayment(providerPaymentId: string): Promise<RazorpayProviderPayment>;
  verifyCheckoutSignature(input: {
    orderId: string;
    paymentId: string;
    signature: string;
  }): boolean;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
}

export function timingSafeMatchHex(aHex: string, bHex: string): boolean {
  const normA = aHex.trim().toLowerCase();
  const normB = bHex.trim().toLowerCase();
  if (!normA || normA.length !== normB.length) {
    return false;
  }
  const a = Buffer.from(normA, "hex");
  const b = Buffer.from(normB, "hex");
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function createRazorpayClient(env: ApiEnv): RazorpayClient {
  const keyId = env.razorpayKeyId?.trim();
  const keySecret = env.razorpayKeySecret?.trim();
  const webhookSecret = env.razorpayWebhookSecret?.trim();

  function requireCheckoutCredentials(): { keyId: string; keySecret: string } {
    if (!keyId || !keySecret || keySecret.length < 8) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Razorpay Test Mode credentials are not configured."
      );
    }
    if (!keyId.startsWith("rzp_test_")) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Only Razorpay Test Mode keys (rzp_test_...) are permitted."
      );
    }
    return { keyId, keySecret };
  }

  function requireWebhookSecret(): string {
    if (!webhookSecret || webhookSecret.length < 8) {
      throw new AppError(
        500,
        "INTERNAL_ERROR",
        "Razorpay webhook secret is not configured."
      );
    }
    return webhookSecret;
  }

  return {
    isCheckoutConfigured() {
      return Boolean(
        keyId &&
          keyId.startsWith("rzp_test_") &&
          keySecret &&
          keySecret.length >= 8
      );
    },
    isWebhookConfigured() {
      return Boolean(webhookSecret && webhookSecret.length >= 8);
    },
    getPublicKeyId() {
      return keyId && keyId.startsWith("rzp_test_") ? keyId : undefined;
    },
    async createOrder(input) {
      const creds = requireCheckoutCredentials();
      const auth = Buffer.from(
        `${creds.keyId}:${creds.keySecret}`,
        "utf8"
      ).toString("base64");

      let res: Response;
      try {
        res = await fetch("https://api.razorpay.com/v1/orders", {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            amount: input.amountPaise,
            currency: "INR",
            receipt: input.receipt,
            notes: input.notes
          })
        });
      } catch {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          "Unable to reach Razorpay Test Mode order gateway."
        );
      }

      if (!res.ok) {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          `Razorpay order creation failed with status ${res.status}.`
        );
      }

      const json = (await res.json()) as Partial<RazorpayProviderOrder>;
      if (
        !json.id ||
        typeof json.amount !== "number" ||
        json.currency !== "INR"
      ) {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          "Razorpay returned an invalid order response."
        );
      }

      return {
        id: json.id,
        amount: json.amount,
        currency: "INR",
        receipt: String(json.receipt ?? input.receipt),
        status: String(json.status ?? "created")
      };
    },
    async fetchPayment(providerPaymentId) {
      const creds = requireCheckoutCredentials();
      const auth = Buffer.from(
        `${creds.keyId}:${creds.keySecret}`,
        "utf8"
      ).toString("base64");

      let res: Response;
      try {
        res = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(providerPaymentId)}`,
          {
            method: "GET",
            headers: {
              Authorization: `Basic ${auth}`
            }
          }
        );
      } catch {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          "Unable to verify payment status with Razorpay gateway."
        );
      }

      if (!res.ok) {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          `Razorpay payment lookup failed with status ${res.status}.`
        );
      }

      const json = (await res.json()) as Partial<RazorpayProviderPayment>;
      if (!json.id || !json.order_id || typeof json.amount !== "number") {
        throw new AppError(
          502,
          "INTERNAL_ERROR",
          "Razorpay returned an invalid payment status payload."
        );
      }

      return {
        id: json.id,
        order_id: json.order_id,
        amount: json.amount,
        currency: String(json.currency ?? "INR"),
        status: String(json.status ?? "created"),
        captured: Boolean(json.captured),
        ...(typeof json.error_description === "string"
          ? { error_description: json.error_description }
          : {})
      };
    },
    verifyCheckoutSignature(input) {
      const creds = requireCheckoutCredentials();
      const expected = createHmac("sha256", creds.keySecret)
        .update(`${input.orderId}|${input.paymentId}`)
        .digest("hex");
      return timingSafeMatchHex(expected, input.signature);
    },
    verifyWebhookSignature(rawBody, signatureHeader) {
      const secret = requireWebhookSecret();
      const expected = createHmac("sha256", secret)
        .update(rawBody)
        .digest("hex");
      return timingSafeMatchHex(expected, signatureHeader);
    }
  };
}
