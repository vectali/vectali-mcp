# Vectali local MCP server

For local stdio MCP clients using a server-side API key. The hosted OAuth MCP at https://api.vectali.com/mcp remains the recommended connector for ChatGPT, Claude and Grok. This repository does not replace it.

Node.js 20+. Clone, run `npm install && npm test`, then configure your client:

```json
{"mcpServers":{"vectali-local":{"command":"node","args":["/absolute/path/vectali-mcp/dist/server.js"],"env":{"VECTALI_API_KEY":"SET_PRIVATELY_IN_YOUR_CLIENT"}}}}
```

Forge generates tool metadata for health, getAllowance, convertImage and getVector. Vectali's wrapper handles multipart and binary responses. Tool input schemas are derived from the runtime Zod definitions. convertImage accepts body.image = {content: BASE64, filename?, contentType?} or {path: LOCAL_PATH, filename?, contentType?}. Optional idempotency_key (or legacy headers["idempotency-key"]) defaults to UUID v4; the top-level key takes precedence. Supply and reuse key and bytes on retries. A successful conversion consumes one existing API credit. getVector returns a base64 embedded resource, preserving PDF/binary bytes. Local paths require VECTALI_WORKSPACE_ROOTS, a JSON array of absolute workspace directories (or createServer third argument {workspaceRoots: [...]}); local reads are disabled by default. Relative paths resolve against the first root. Absolute paths must fall within a configured root. Traversal, symlink components, non-regular files and files over 10 MiB are rejected. Only explicitly trusted workspace directories should be configured. The server never fetches arbitrary image URLs, purchases plans or modifies billing. There are no automatic retries.

Upload limits: 10 MiB, 4 million pixels, 4096 per side. Use local paths to avoid putting large base64 images in context. Base64 inputs are limited to 13,981,016 characters and decoded uploads to 10 MiB. Binary outputs can still exceed a host context limit. Keep keys private. [Generation source](https://github.com/vectali/api-tooling).
