#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { formats, idempotencyPattern } from "./sdk/contract.js";
import { Server } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { tools as generatedTools } from "./generated/index.js";
import { createClient, ApiError } from "./sdk/index.js";

export function createServer(token: string, baseUrl?: string) {
  const client = createClient({ token, baseUrl });

  const server = new Server(
    { name: "vectali-local", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );

  const tools = generatedTools.map((tool) => ({
    name: tool.name,
    description:
      tool.description +
      (tool.name === "convertImage"
        ? "\nSupply body.image as {content: BASE64, filename: 'image.png', contentType: 'image/png'}. No local paths or image URLs. This spends one existing API credit. Supply headers['idempotency-key'] when retrying the same image."
        : ""),
    inputSchema: tool.inputSchema,
    annotations: tool.annotations,
  }));

  server.setRequestHandler("tools/list", async () => ({ tools }));
  server.setRequestHandler("tools/call", async (request) => {
    const a = request.params.arguments ?? {};

    try {
      if (request.params.name === "health" || request.params.name === "getAllowance") {
        if (Object.keys(a).length) throw new Error("This tool accepts no arguments.");

        const result =
          request.params.name === "health" ? await client.health() : await client.getAllowance();

        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result,
        };
      }

      if (request.params.name === "convertImage") {
        const parsed = z
          .object({
            body: z
              .object({
                image: z
                  .object({
                    content: z
                      .string()
                      .min(1)
                      .max(13981016)
                      .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
                    filename: z.string().max(255).default("image.png"),
                    contentType: z.string().max(128).default("application/octet-stream"),
                  })
                  .strict(),
              })
              .strict(),
            headers: z
              .object({ "idempotency-key": z.string().regex(new RegExp(idempotencyPattern)) })
              .strict(),
          })
          .strict()
          .parse(a);

        const image = parsed.body.image;
        const key = parsed.headers["idempotency-key"];

        const result = await client.convertImage({
          image: new Blob([Buffer.from(image.content, "base64")], {
            type: image.contentType,
          }),
          filename: image.filename,
          idempotencyKey: key,
        });

        // The output schema describes wire names; the TypeScript client uses camelCase.
        const wire = {
          conversion_id: result.conversionId,
          svg: result.svg,
          format: result.format,
          paths: result.paths,
          processing_ms: result.processingMs,
          optimized_bytes: result.optimizedBytes,
          allowance_used_this_call: result.allowanceUsedThisCall,
          reused_result: result.reusedResult,
        };

        return { content: [{ type: "text", text: JSON.stringify(wire) }], structuredContent: wire };
      }

      if (request.params.name === "getVector") {
        const { path } = z
          .object({ path: z.object({ conversion_id: z.uuid(), format: z.enum(formats) }).strict() })
          .strict()
          .parse(a);

        const result = await client.getVector({
          conversionId: path.conversion_id,
          format: path.format,
        });

        return {
          content: [
            {
              type: "resource",
              resource: {
                uri: `vectali://conversions/${path.conversion_id}/${path.format}`,
                mimeType: result.contentType,
                blob: Buffer.from(result.bytes).toString("base64"),
              },
            },
          ],
        };
      }

      throw new Error("Unknown tool.");
    } catch (error) {
      const body =
        error instanceof ApiError
          ? {
              error: error.message,
              status: error.status,
              request_id: error.response.headers.get("X-Vectali-Request-Id"),
              retry_after: error.response.headers.get("Retry-After"),
            }
          : { error: error instanceof Error ? error.message : "Tool failed." };

      return { isError: true, content: [{ type: "text", text: JSON.stringify(body) }] };
    }
  });

  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.VECTALI_API_KEY;

  if (!token) {
    console.error("Set VECTALI_API_KEY in your environment.");
    process.exitCode = 1;
  } else
    createServer(token, process.env.VECTALI_BASE_URL)
      .connect(new StdioServerTransport())
      .catch(() => {
        console.error("Could not start Vectali MCP server.");
        process.exitCode = 1;
      });
}
