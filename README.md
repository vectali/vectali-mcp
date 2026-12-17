<a href="https://vectali.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-dark.svg#gh-dark-mode-only">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-light.svg#gh-light-mode-only">
    <img alt="Vectali" width="240" src="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-light.svg">
  </picture>
</a>

# Vectali Local MCP Server

Local stdio Model Context Protocol (MCP) server for Vectali, authenticated with your server-side API key. Requires Node.js 20+ and has no external runtime dependencies.

> For remote MCP connections, use the hosted OAuth endpoint at `https://api.vectali.com/mcp`. Use the local package for stdio connections and workspace file uploads.

[Documentation](https://vectali.com/docs/) · [Code Examples](https://vectali.com/docs/code-examples/) · [API Keys](https://app.vectali.com/api) · [Pricing](https://vectali.com/pricing/#api) · [For Agents](https://vectali.com/agents/)

## Run with npx

```sh
npx -y @vectali/mcp
```

## Client configuration

The server requires `VECTALI_API_KEY` in its environment at startup. Set `VECTALI_WORKSPACE_ROOTS` to enable uploads from specific local directories.

```json
{
  "mcpServers": {
    "vectali-local": {
      "command": "npx",
      "args": ["-y", "@vectali/mcp"],
      "env": {
        "VECTALI_WORKSPACE_ROOTS": "[\"/absolute/path/to/your/workspace\"]"
      }
    }
  }
}
```

## Tools Exposed

| Tool | Description |
| --- | --- |
| `convertImage` | Traces an image into clean SVG paths. Accepts `{ path, filename?, contentType? }` (preferred to save LLM context tokens) or `{ content: BASE64, filename?, contentType? }`. Optional `idempotency_key`. |
| `getVector` | Retrieves `svg`, `pdf`, `eps`, or `dxf` for a previous `conversion_id` as an embedded resource without spending another credit. |
| `getAllowance` | Reads remaining API credits, monthly plan allowance, and free trial conversions. |
| `health` | Public API health check. |

## Local File Security

- Local file reads are **disabled by default** until `VECTALI_WORKSPACE_ROOTS` is set to a JSON array of explicit, trusted absolute directories.
- Path traversal, symlink escapes, non-regular files, and files over 10 MiB are rejected.
- Base64 payloads are capped at 13,981,016 characters (10 MiB decoded).
- Never fetches arbitrary URLs, never purchases plans, and never modifies billing.

## Pricing

Every verified account includes **3 free lifetime hosted trial conversions**. No credit card required.

[Monthly API plans](https://vectali.com/pricing/#api) range from **$19/month for 500 conversions** (about $0.038 per image) to **$1,199/month for 100,000 conversions** (about $0.012 per image). These rates assume you use the full monthly allowance. The REST API, SDKs, CLI, and MCP share one allowance.

One credit covers one successful new conversion. Failed conversions use no credits. Stored conversions include **SVG, PDF, EPS, and DXF** downloads. With `store=false`, you get the SVG immediately and cannot download any format later.

## Image limits

The hosted API and remote MCP accept PNG, JPG, GIF, BMP, and WebP files up to **10 MiB**, **36 MP**, and **8,192 px per side**. If an image exceeds **4 MP** or **4,096 px per side**, the service automatically resizes it to fit both limits before tracing.

## Requests and retries

- **Idempotent retries:** Every conversion accepts an `Idempotency-Key` (auto-generated UUID v4 if omitted). For stored conversions, retry with the same key, image bytes, and cleanup options to recover the result without using another credit.
- **No automatic retries:** Failed requests raise a structured error with HTTP status, `X-Vectali-Request-Id`, and `Retry-After`.
- **Server-side only:** Keep `VECTALI_API_KEY` in server environment variables, never in browser code, prompts, or Git.
- **Safe transport defaults:** 260-second timeout, redirects disabled, and cookies ignored.

---

Apache-2.0 · Source & tests in [vectali/api-tooling](https://github.com/vectali/api-tooling) (`v0.5.0`).
