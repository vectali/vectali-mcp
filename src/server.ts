#!/usr/bin/env node
import { pathToFileURL } from "node:url";
import { constants } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { limits, version } from "./sdk/contract.js";
import { tools as generatedTools } from "./generated/index.js";
import { createClient, ApiError } from "./sdk/index.js";
import { inputSchemas, parseInput } from "./input.js";
import { stdioTransport, toolServer } from "./stdio.js";

export { inputSchemas, parseInput };

export interface ServerOptions {
  workspaceRoots?: readonly string[];
}

function within(root: string, path: string) {
  const part = relative(root, path);
  return (
    part === "" ||
    (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${sep}`))
  );
}

async function readWorkspaceImage(path: string, roots: readonly string[]) {
  if (!roots.length)
    throw new Error("Local files require configured workspace roots.");
  if (path.split(/[\\/]/).includes(".."))
    throw new Error("Path traversal is not allowed.");
  const locations = await Promise.all(
    roots.map(async (root) => ({
      requested: resolve(root),
      canonical: await realpath(root),
    })),
  );
  const requested = resolve(locations[0].requested, path);
  const location = locations.find(
    ({ requested: root, canonical }) =>
      within(root, requested) || within(canonical, requested),
  );
  if (!location)
    throw new Error("Image path is outside configured workspace roots.");
  // Configured roots may use an OS alias such as macOS /var -> /private/var.
  const root = location.canonical;
  const candidate = within(location.requested, requested)
    ? resolve(root, relative(location.requested, requested))
    : requested;
  let component = root;
  for (const part of relative(root, candidate).split(sep).filter(Boolean)) {
    component = resolve(component, part);
    if ((await lstat(component)).isSymbolicLink())
      throw new Error("Symlink image paths are not allowed.");
  }
  const before = await lstat(candidate);
  if (!before.isFile() || before.size === 0 || before.size > limits.bytes)
    throw new Error(
      `Supply a regular nonempty image file of at most ${limits.bytes} bytes.`,
    );
  const file = await open(
    candidate,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    const canonical = await realpath(candidate);
    if (
      !within(root, canonical) ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      !stat.isFile()
    )
      throw new Error("Image path changed while opening it.");
    // Read at most limit + 1 even if the file grows after stat().
    const bytes = Buffer.alloc(limits.bytes + 1);
    let size = 0;
    while (size < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        size,
        bytes.length - size,
        null,
      );
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (!size || size > limits.bytes)
      throw new Error("Image exceeds the upload limit or is empty.");
    return bytes.subarray(0, size);
  } finally {
    await file.close();
  }
}

export function createServer(
  token: string,
  baseUrl?: string,
  options: ServerOptions = {},
) {
  const roots = options.workspaceRoots ?? [];
  if (roots.length > 16 || roots.some((root) => !isAbsolute(root)))
    throw new Error("Configure at most 16 absolute workspace roots.");
  const client = createClient({ token, baseUrl });

  const tools = generatedTools.map((tool) => ({
    name: tool.name,
    description:
      tool.description +
      (tool.name === "convertImage"
        ? "\nSupply body.image as {path: LOCAL_PATH} within configured workspace roots or {content: BASE64}; optional filename/contentType. Maximum 10 MiB. This spends one existing API credit. Optional idempotency_key (or legacy headers['idempotency-key']) defaults to UUID v4. Supply and reuse the same key and bytes on retries."
        : ""),
    inputSchema: inputSchemas[tool.name as keyof typeof inputSchemas],
    annotations: tool.annotations,
  }));

  return toolServer(version, tools, async (name, args) => {
    try {
      if (name === "health" || name === "getAllowance") {
        parseInput(name, args);

        const result =
          name === "health"
            ? await client.health()
            : await client.getAllowance();

        return {
          content: [{ type: "text", text: JSON.stringify(result) }],
          structuredContent: result,
        };
      }

      if (name === "convertImage") {
        const parsed = parseInput(name, args);
        const image = parsed.body.image;
        const bytes =
          "path" in image
            ? await readWorkspaceImage(image.path, roots)
            : Buffer.from(image.content, "base64");
        const key =
          parsed.idempotency_key ?? parsed.headers?.["idempotency-key"];

        const result = await client.convertImage({
          image: new Blob([new Uint8Array(bytes)], {
            type: image.contentType ?? "application/octet-stream",
          }),
          filename:
            image.filename ??
            ("path" in image ? basename(image.path) : "image.png"),
          idempotencyKey: key,
          removeBackground: parsed.body.remove_background,
          removeCheckerboard: parsed.body.remove_checkerboard,
          enhance: parsed.body.enhance,
          palette: parsed.body.palette,
          geometricSnap: parsed.body.geometric_snap,
          geometrySnap: parsed.body.geometry_snap,
          store: parsed.body.store,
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
          background_path: result.backgroundPath,
          enhance_path: result.enhancePath,
          checkerboard_detected: result.checkerboardDetected,
          stored: result.stored,
        };

        return {
          content: [{ type: "text", text: JSON.stringify(wire) }],
          structuredContent: wire,
        };
      }

      if (name === "getVector") {
        const { path } = parseInput(name, args);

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

      return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify(body) }],
      };
    }
  });
}

const entry = process.argv[1]
  ? await realpath(process.argv[1]).catch(() => undefined)
  : undefined;
if (entry && import.meta.url === pathToFileURL(entry).href) {
  const token = process.env.VECTALI_API_KEY;

  if (!token) {
    console.error("Set VECTALI_API_KEY in your environment.");
    process.exitCode = 1;
  } else {
    try {
      const workspaceRoots: unknown = JSON.parse(
        process.env.VECTALI_WORKSPACE_ROOTS ?? "[]",
      );
      if (
        !Array.isArray(workspaceRoots) ||
        workspaceRoots.some((root) => typeof root !== "string")
      )
        throw new Error("Workspace roots must be an array of paths.");
      await createServer(token, process.env.VECTALI_BASE_URL, {
        workspaceRoots,
      }).connect(stdioTransport());
    } catch {
      console.error("Could not start Vectali MCP server.");
      process.exitCode = 1;
    }
  }
}
