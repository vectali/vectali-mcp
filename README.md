# Vectali local MCP server

For local stdio MCP clients using a server-side API key. The hosted OAuth MCP at https://api.vectali.com/mcp remains the recommended connector for ChatGPT, Claude and Grok. This repository does not replace it.

Node.js 26+. Clone, run `npm install && npm test`, then configure your client:

```json
{"mcpServers":{"vectali-local":{"command":"node","args":["/absolute/path/vectali-mcp/dist/server.js"],"env":{"VECTALI_API_KEY":"SET_PRIVATELY_IN_YOUR_CLIENT"}}}}
```

Forge generates tool metadata for health, getAllowance, convertImage and getVector. Vectali's wrapper handles multipart and binary responses. convertImage accepts body.image = {content: BASE64, filename, contentType} and requires headers["idempotency-key"]. Reuse key and bytes on retries. A successful conversion consumes one existing API credit. getVector returns a base64 embedded resource, preserving PDF/binary bytes. The server never reads local paths, fetches arbitrary image URLs, purchases plans or modifies billing. There are no automatic retries.

Upload limits: 10 MiB, 4 million pixels, 4096 per side. Large base64 inputs/outputs can exceed a host's context limits; use the hosted OAuth connector's upload handoff for those clients. Keep keys private. [Generation source](https://github.com/vectali/api-tooling).
