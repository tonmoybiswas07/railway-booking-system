import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import {
  formatProviderAmount,
  mapSslCommerzStatus,
  type WebhookEventType,
} from "./payment.rules";

export type ProviderCheckoutInput = {
  paymentId: string;
  providerOrderId: string;
  amount: number;
  currency: string;
  customer: { name: string; email: string; phone?: string };
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
};

export type VerifiedProviderPayment = {
  status: WebhookEventType | "pending";
  valId: string;
  providerOrderId: string;
  amount: number;
  currency: string;
  storeId?: string;
  providerPaymentId?: string;
  rawStatus?: string;
};

export function sslCommerzConfig() {
  const storeId = env.SSLCOMMERZ_STORE_ID;
  const storePassword = env.SSLCOMMERZ_STORE_PASSWORD;
  if (!storeId || !storePassword) {
    throw new AppError({
      statusCode: 500,
      code: "PAYMENT_CONFIGURATION_ERROR",
      message: "SSLCommerz credentials are not configured",
    });
  }
  return {
    storeId,
    storePassword,
    baseUrl: env.SSLCOMMERZ_SANDBOX
      ? "https://sandbox.sslcommerz.com"
      : "https://securepay.sslcommerz.com",
  };
}

/** Sandbox/test provider checkout page hosted by the web app. */
export function createTestCheckoutUrl(paymentId: string): string {
  const appUrl = env.APP_URL.replace(/\/+$/, "");
  return `${appUrl}/dashboard/payments/checkout/${paymentId}`;
}

/**
 * Creates an SSLCommerz payment session server-side. Store credentials stay on
 * the server; only the returned gateway checkout URL is shared with the client.
 */
export async function createSslCommerzCheckout(
  input: ProviderCheckoutInput,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const { storeId, storePassword, baseUrl } = sslCommerzConfig();
  const body = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePassword,
    total_amount: formatProviderAmount(input.amount),
    currency: input.currency,
    tran_id: input.providerOrderId,
    success_url: input.successUrl,
    fail_url: input.failUrl,
    cancel_url: input.cancelUrl,
    ipn_url: input.ipnUrl,
    shipping_method: "NO",
    product_name: "Railway ticket",
    product_category: "Railway",
    product_profile: "general",
    cus_name: input.customer.name,
    cus_email: input.customer.email,
    cus_phone: input.customer.phone ?? "00000000000",
    num_of_item: "1",
  });

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/gwprocess/v4/api.php`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
  } catch {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Unable to reach payment provider",
    });
  }

  if (!response.ok) {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Payment provider rejected the checkout request",
    });
  }

  const json = (await response.json().catch(() => null)) as
    | { status?: string; GatewayPageURL?: string }
    | null;
  if (json?.status !== "SUCCESS" || !json.GatewayPageURL || !/^https?:\/\//i.test(json.GatewayPageURL)) {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Payment provider did not return a valid checkout URL",
    });
  }
  return json.GatewayPageURL;
}

/**
 * Server-side SSLCommerz validation API call. The validation response is the
 * authoritative source for payment status, amount, currency and transaction id.
 */
export async function validateSslCommerzPayment(
  valId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedProviderPayment> {
  const { storeId, storePassword, baseUrl } = sslCommerzConfig();
  const params = new URLSearchParams({
    val_id: valId,
    store_id: storeId,
    store_passwd: storePassword,
    format: "json",
  });

  let response: Response;
  try {
    response = await fetchImpl(
      `${baseUrl}/validator/api/validationserverAPI.php?${params.toString()}`,
      { method: "GET" },
    );
  } catch {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Unable to reach payment provider for verification",
    });
  }

  if (!response.ok) {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Payment provider verification failed",
    });
  }

  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json) {
    throw new AppError({
      statusCode: 502,
      code: "PAYMENT_PROVIDER_ERROR",
      message: "Payment provider returned an invalid verification response",
    });
  }

  const rawStatus = typeof json.status === "string" ? json.status : "";
  return {
    status: mapSslCommerzStatus(rawStatus),
    valId: typeof json.val_id === "string" && json.val_id ? json.val_id : valId,
    providerOrderId: typeof json.tran_id === "string" ? json.tran_id : "",
    amount: Number(json.amount),
    currency:
      typeof json.currency === "string"
        ? json.currency
        : typeof json.currency_original === "string"
          ? json.currency_original
          : "",
    storeId: typeof json.store_id === "string" ? json.store_id : undefined,
    providerPaymentId:
      typeof json.bank_tran_id === "string" && json.bank_tran_id
        ? json.bank_tran_id
        : undefined,
    rawStatus,
  };
}

export async function createProviderCheckout(
  input: ProviderCheckoutInput,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (env.PAYMENT_PROVIDER === "test") return createTestCheckoutUrl(input.paymentId);
  if (env.PAYMENT_PROVIDER === "sslcommerz") return createSslCommerzCheckout(input, fetchImpl);
  throw new AppError({
    statusCode: 500,
    code: "PAYMENT_CONFIGURATION_ERROR",
    message: "Unsupported payment provider configuration",
  });
}
