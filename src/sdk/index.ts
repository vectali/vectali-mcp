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
import {
  limits,
  formats,
  idempotencyPattern,
  publicOperations,
} from "./contract.js";

export { ApiError };

export type { Conversion, RequestOptions };

export type { BillingSummary } from "./generated/models.js";

export type VectorFormat = (typeof formats)[number];

export interface VectaliOptions extends Omit<
  ClientOptions,
  "baseUrl" | "token"
> {
  baseUrl?: string;
  token?: string;
  apiKey?: string;
  timeoutMs?: number;
}

export interface ConvertOptions {
  filename?: string;
  contentType?: string;
  idempotencyKey?: string;
  removeBackground?: string;
  removeCheckerboard?: boolean;
  enhance?: string;
  palette?: string | readonly string[];
  geometricSnap?: string;
  geometrySnap?: string;
  store?: boolean;
}

export interface ConvertImageRequest {
  image: Blob;
  filename?: string;
  idempotencyKey?: string;
  removeBackground?: string;
  removeCheckerboard?: boolean;
  enhance?: string;
  palette?: string | readonly string[];
  geometricSnap?: string;
  geometrySnap?: string;
  store?: boolean;
}

export interface DownloadRequest {
  conversionId: string;
  format: VectorFormat;
}

export interface VectorDownload {
  bytes: Uint8Array;
  contentType: string;
}

export class Vectali {
  private readonly client: ReturnType<typeof createGeneratedClient>;

  constructor(options: VectaliOptions = {}) {
    options = { ...options, token: options.apiKey ?? options.token };
    const timeoutMs = options.timeoutMs ?? 260_000;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0)
      throw new Error("timeoutMs must be positive.");
    if (
      options.token !== undefined &&
      (typeof options.token !== "string" || /[\r\n]/.test(options.token))
    )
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
    const safeFetch: typeof fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const headers = new Headers(init?.headers);
      if (
        publicOperations.some(
          (op) =>
            op.path === url.pathname && op.method === (init?.method ?? "GET"),
        )
      )
        headers.delete("Authorization");
      else if (!options.token)
        throw new Error("A Vectali API token is required.");
      const timeout = AbortSignal.timeout(timeoutMs);
      const signal = init?.signal
        ? AbortSignal.any([init.signal, timeout])
        : timeout;
      return transport(input, {
        ...init,
        headers,
        signal,
        redirect: "error",
        credentials: "omit",
      });
    };
    this.client = createGeneratedClient({
      ...options,
      // Forge requires a token at construction; public requests strip this placeholder.
      token: options.token || "public-operation",
      baseUrl: base.origin,
      fetch: safeFetch,
    });
  }

  // Accept the legacy empty request plus options as well as health(call).
  health(call?: RequestOptions, legacyCall?: RequestOptions) {
    return this.client.health(undefined, legacyCall ?? call);
  }

  getAllowance(call?: RequestOptions, legacyCall?: RequestOptions) {
    return this.client.getAllowance(undefined, legacyCall ?? call);
  }

  convert(
    image: Blob | File | Uint8Array | ArrayBuffer,
    opts: ConvertOptions = {},
    call?: RequestOptions,
  ): Promise<Conversion> {
    const filename =
      opts.filename ??
      (typeof File !== "undefined" && image instanceof File
        ? image.name
        : "image.png");
    const blob =
      image instanceof Blob
        ? image
        : new Blob([
            image instanceof Uint8Array ? new Uint8Array(image) : image,
          ]);
    const typed = opts.contentType
      ? blob.slice(0, blob.size, opts.contentType)
      : blob;
    return this.convertImage({ ...opts, image: typed, filename }, call);
  }

  download(
    conversionId: string,
    format: VectorFormat,
    call?: RequestOptions,
  ): Promise<VectorDownload> {
    return this.getVector({ conversionId, format }, call);
  }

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

    const key = input.idempotencyKey ?? globalThis.crypto.randomUUID();
    if (!new RegExp(idempotencyPattern).test(key))
      throw new Error(
        "Supply an 8–128 character Idempotency-Key and reuse it when retrying the same image.",
      );
    const body = new FormData();
    body.set("image", input.image, input.filename ?? "image.png");
    const options = {
      remove_background: input.removeBackground,
      remove_checkerboard: input.removeCheckerboard,
      enhance: input.enhance,
      palette:
        typeof input.palette === "string"
          ? input.palette
          : input.palette?.join(","),
      geometric_snap: input.geometricSnap,
      geometry_snap: input.geometrySnap,
      store: input.store,
    };
    for (const [name, value] of Object.entries(options))
      if (value !== undefined) body.set(name, String(value));

    let response!: Response;
    const headers = new Headers(call?.headers);
    headers.set("Idempotency-Key", key);
    const decoded = await this.client.convertImage(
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
  }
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
    const bytes = await this.client.getVector(input, {
      ...call,
      onResponse(response) {
        contentType = response.headers.get("Content-Type") ?? contentType;
        call?.onResponse?.(response);
      },
    });
    return { bytes, contentType };
  }
}

/** Backward-compatible factory for the Vectali facade. */
export function createClient(options: VectaliOptions = {}): Vectali {
  return new Vectali(options);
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
