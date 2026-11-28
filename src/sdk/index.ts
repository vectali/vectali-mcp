/* oxlint-disable anti-slop/no-runtime-typeof -- Validate untrusted HTTP payloads at this dependency-free transport boundary. */
// Vectali's validation and safe defaults around the pinned Forge client.
import {
  createClient as createGeneratedClient,
  ApiError,
} from "./generated/index.js";
import type {
  ClientOptions,
  Conversion,
  RequestOptions,
} from "./generated/index.js";
import { limits, formats, idempotencyPattern } from "./contract.js";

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
        base.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
      )) ||
    base.username ||
    base.password ||
    base.search ||
    base.hash ||
    base.pathname !== "/"
  )
    throw new Error(
      "baseUrl must be an HTTPS origin (HTTP is allowed on localhost).",
    );
  const transport = options.fetch ?? globalThis.fetch;
  // Refuse redirects so credentials and uploaded artwork stay on the configured origin.
  const safeFetch: typeof fetch = (input, init) =>
    transport(input, { ...init, redirect: "error" });
  const client = createGeneratedClient({
    ...options,
    baseUrl: base.origin,
    fetch: safeFetch,
  });

  return {
    ...client,
    async convertImage(
      input: ConvertImageRequest,
      call?: RequestOptions,
    ): Promise<Conversion> {
      if (
        !(input.image instanceof Blob) ||
        !input.image.size ||
        input.image.size > limits.bytes
      )
        throw new Error(
          `Supply a nonempty image of at most ${limits.bytes} bytes.`,
        );

      if (!new RegExp(idempotencyPattern).test(input.idempotencyKey))
        throw new Error(
          "Supply an 8–128 character Idempotency-Key and reuse it when retrying the same image.",
        );
      const body = new FormData();
      body.set("image", input.image, input.filename ?? "image.png");

      let response!: Response;
      const headers = new Headers(call?.headers);
      headers.set("Idempotency-Key", input.idempotencyKey);
      const decoded = await client.convertImage(
        { body },
        {
          ...call,
          headers,
          onResponse(value) {
            response = value;
            call?.onResponse?.(value);
          },
        },
      );
      if (!isConversion(decoded))
        throw new ApiError("Invalid conversion response", response, decoded);

      return decoded;
    },
    async getVector(
      input: DownloadRequest,
      call?: RequestOptions,
    ): Promise<VectorDownload> {
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          input.conversionId,
        ) ||
        !formats.includes(input.format)
      )
        throw new Error(
          "Supply a conversion UUID and svg, pdf, eps or dxf format.",
        );

      let contentType = "application/octet-stream";
      const bytes = await client.getVector(input, {
        ...call,
        onResponse(response) {
          contentType = response.headers.get("Content-Type") ?? contentType;
          call?.onResponse?.(response);
        },
      });
      return { bytes, contentType };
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
