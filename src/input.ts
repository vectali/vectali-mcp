import { formats, idempotencyPattern, limits } from "./sdk/contract.js";

type Schema =
  | {
      type: "object";
      properties: Record<string, Schema>;
      required: string[];
      additionalProperties: false;
    }
  | {
      type: "string";
      minLength?: number;
      maxLength?: number;
      pattern?: string;
      enum?: readonly string[];
    }
  | { type: "boolean" }
  | { anyOf: readonly Schema[] };

function object(
  properties: Record<string, Schema>,
  ...required: string[]
): Schema {
  return { type: "object", properties, required, additionalProperties: false };
}

const imageOptions = {
  filename: { type: "string", maxLength: 255 },
  contentType: { type: "string", maxLength: 128 },
} as const;
const idempotencyKey = { type: "string", pattern: idempotencyPattern } as const;
const base64Pattern =
  "^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$";

export const inputSchemas = {
  health: object({}),
  getAllowance: object({}),
  convertImage: object(
    {
      body: object(
        {
          remove_background: {
            type: "string",
            enum: ["preserve", "auto", "graphic"],
          },
          remove_checkerboard: { type: "boolean" },
          enhance: { type: "string", enum: ["off", "auto", "clean2x"] },
          palette: { type: "string" },
          geometric_snap: { type: "string", enum: ["off", "standard", "cad"] },
          geometry_snap: { type: "string", enum: ["off", "standard", "cad"] },
          store: { type: "boolean" },
          image: {
            anyOf: [
              object(
                {
                  ...imageOptions,
                  content: {
                    type: "string",
                    minLength: 1,
                    maxLength: Math.ceil(limits.bytes / 3) * 4,
                    pattern: base64Pattern,
                  },
                },
                "content",
              ),
              object(
                {
                  ...imageOptions,
                  path: {
                    type: "string",
                    minLength: 1,
                    maxLength: 4096,
                    pattern: "^[^\\x00]+$",
                  },
                },
                "path",
              ),
            ],
          },
        },
        "image",
      ),
      idempotency_key: idempotencyKey,
      headers: object({ "idempotency-key": idempotencyKey }),
    },
    "body",
  ),
  getVector: object(
    {
      path: object(
        {
          conversion_id: {
            type: "string",
            pattern:
              "^(?:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|[fF]{8}-[fF]{4}-[fF]{4}-[fF]{4}-[fF]{12})$",
          },
          format: { type: "string", enum: formats },
        },
        "conversion_id",
        "format",
      ),
    },
    "path",
  ),
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matches(schema: Schema, value: unknown): boolean {
  if ("anyOf" in schema)
    return schema.anyOf.some((part) => matches(part, value));
  if (schema.type === "object") {
    return (
      isRecord(value) &&
      schema.required.every((name) => Object.hasOwn(value, name)) &&
      Object.entries(value).every(
        ([name, item]) =>
          Object.hasOwn(schema.properties, name) &&
          matches(schema.properties[name], item),
      )
    );
  }
  if (schema.type === "boolean") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  // Base64 is ASCII. Use its byte length directly and avoid a repeat-group regex on large inputs.
  if (schema.pattern === base64Pattern)
    return (
      value.length > 0 &&
      value.length <= schema.maxLength! &&
      value.length % 4 === 0 &&
      /^[A-Za-z0-9+/]+={0,2}(?![\s\S])/.test(value)
    );
  if (schema.minLength !== undefined || schema.maxLength !== undefined) {
    let length = 0;
    for (const _ of value) {
      if (++length > (schema.maxLength ?? Infinity)) return false;
    }
    if (length < (schema.minLength ?? 0)) return false;
  }
  if (schema.enum && !schema.enum.includes(value)) return false;
  return schema.pattern === undefined || new RegExp(schema.pattern).test(value);
}

type ImageOptions = { filename?: string; contentType?: string };
type Inputs = {
  health: Record<string, never>;
  getAllowance: Record<string, never>;
  convertImage: {
    body: {
      image: ImageOptions & ({ content: string } | { path: string });
      remove_background?: string;
      remove_checkerboard?: boolean;
      enhance?: string;
      palette?: string;
      geometric_snap?: string;
      geometry_snap?: string;
      store?: boolean;
    };
    idempotency_key?: string;
    headers?: { "idempotency-key"?: string };
  };
  getVector: {
    path: { conversion_id: string; format: (typeof formats)[number] };
  };
};

export function parseInput<K extends keyof Inputs>(
  name: K,
  input: unknown,
): Inputs[K] {
  if (!matches(inputSchemas[name], input))
    throw new Error("Invalid tool arguments.");
  return input as Inputs[K];
}
