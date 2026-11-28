/* oxlint-disable anti-slop/no-runtime-typeof -- Validate untrusted HTTP payloads at this dependency-free transport boundary. */
// Vectali's binary/multipart adapter around the pinned Forge JSON client.
import { createClient as createJsonClient, ApiError } from "./generated/index.js";
import { ConversionCodec } from "./generated/models.js";
import type { ClientOptions, Conversion, RequestOptions } from "./generated/index.js";
import { routes, limits, formats, idempotencyPattern } from "./contract.js";

export { ApiError };

export type { Conversion, RequestOptions };

export type { BillingSummary } from "./generated/models.js";

export type VectorFormat = (typeof formats)[number];

export interface VectaliOptions extends Omit<ClientOptions, "baseUrl"> {
  baseUrl?: string;
}

export interface ConvertImageRequest {
  image: Blob;
  filename?: string;
  idempotencyKey: string;
}

export interface DownloadRequest {
  conversionId: string;
  format: VectorFormat;
}

export interface VectorDownload {
  bytes: Uint8Array;
  contentType: string;
}

export function createClient(options: VectaliOptions) {
  if (!options.token || /[\r\n]/.test(options.token))
    throw new Error("A Vectali API token is required.");
  const base = new URL(options.baseUrl ?? "https://api.vectali.com");

  if (
    (base.protocol !== "https:" &&
      !(
        base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
      )) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/"
  )
    throw new Error("baseUrl must be an HTTPS origin (HTTP is allowed on localhost).");
  const transport = options.fetch ?? globalThis.fetch;
  // Refuse redirects so credentials and uploaded artwork stay on the configured origin.
  const safeFetch: typeof fetch = (input, init) => transport(input, { ...init, redirect: "error" });
  const client = createJsonClient({ ...options, baseUrl: base.origin, fetch: safeFetch });

  async function request(path: string, init: RequestInit, call: RequestOptions = {}) {
    const headers = new Headers(options.headers);
    new Headers(call.headers).forEach((value, key) => headers.set(key, value));
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    headers.set("Authorization", `Bearer ${options.token}`);
    const url = new URL(path, base);

    for (const source of [options.query, call.query])
      source?.forEach((value, key) => url.searchParams.append(key, value));
    const response = await safeFetch(url, { ...init, headers, signal: call.signal });
    call.onResponse?.(response);

    if (!response.ok) {
      const text = await response.text();
      let details: unknown = text;

      try {
        details = JSON.parse(text);
      } catch {
        /* Preserve non-JSON edge failures. */
      }

      const message =
        details &&
        typeof details === "object" &&
        "error" in details &&
        typeof details.error === "string"
          ? details.error
          : `Vectali request failed (${response.status})`;

      throw new ApiError(message, response, details);
    }

    return response;
  }

  return {
    ...client,
    async convertImage(input: ConvertImageRequest, call?: RequestOptions): Promise<Conversion> {
      if (!(input.image instanceof Blob) || !input.image.size || input.image.size > limits.bytes)
        throw new Error(`Supply a nonempty image of at most ${limits.bytes} bytes.`);

      if (!new RegExp(idempotencyPattern).test(input.idempotencyKey))
        throw new Error(
          "Supply an 8–128 character Idempotency-Key and reuse it when retrying the same image.",
        );
      const body = new FormData();
      body.set("image", input.image, input.filename ?? "image.png");

      const response = await request(
        routes.convertImage,
        { method: "POST", body, headers: { "Idempotency-Key": input.idempotencyKey } },
        call,
      );

      const decoded = ConversionCodec.decode(await response.json());

      if (!isConversion(decoded))
        throw new ApiError("Invalid conversion response", response, decoded);

      return decoded;
    },
    async getVector(input: DownloadRequest, call?: RequestOptions): Promise<VectorDownload> {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.conversionId,
        ) ||
        !formats.includes(input.format)
      )
        throw new Error("Supply a conversion UUID and svg, pdf, eps or dxf format.");

      const path = routes.getVector
        .replace("{conversion_id}", encodeURIComponent(input.conversionId))
        .replace("{format}", input.format);

      const response = await request(path, { method: "GET" }, call);

      return {
        bytes: new Uint8Array(await response.arrayBuffer()),
        contentType: response.headers.get("Content-Type") ?? "application/octet-stream",
      };
    },
  };
}

function isConversion(value: unknown): value is Conversion {
  return (
    !!value &&
    typeof value === "object" &&
    "conversionId" in value &&
    typeof value.conversionId === "string" &&
    "svg" in value &&
    typeof value.svg === "string" &&
    /<svg(?:\s|\/|>)/i.test(value.svg) &&
    "format" in value &&
    value.format === "svg" &&
    "paths" in value &&
    typeof value.paths === "number" &&
    Number.isSafeInteger(value.paths) &&
    value.paths >= 0 &&
    "processingMs" in value &&
    typeof value.processingMs === "number" &&
    Number.isSafeInteger(value.processingMs) &&
    value.processingMs >= 0 &&
    "optimizedBytes" in value &&
    typeof value.optimizedBytes === "number" &&
    Number.isSafeInteger(value.optimizedBytes) &&
    value.optimizedBytes >= 0 &&
    (!("allowanceUsedThisCall" in value) ||
      value.allowanceUsedThisCall === 0 ||
      value.allowanceUsedThisCall === 1) &&
    (!("reusedResult" in value) || typeof value.reusedResult === "boolean")
  );
}
