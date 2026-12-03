<a href="https://vectali.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-dark.svg#gh-dark-mode-only">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-light.svg#gh-light-mode-only">
    <img alt="Vectali" width="240" src="https://raw.githubusercontent.com/vectali/.github/main/assets/vectali-logo-light.svg">
  </picture>
</a>

# Vectali Local MCP Server

Local stdio Model Context Protocol (MCP) server for Vectali, authenticated with your server-side API key. Requires Node.js 20+.

> **Using ChatGPT, Claude Desktop, or Cursor remotely?** Prefer the hosted OAuth MCP server at `https://api.vectali.com/mcp` (no local build or API key config required). Use this package when you need a local stdio MCP server or local workspace file uploads.

[Documentation](https://vectali.com/docs/) · [Code Examples](https://vectali.com/docs/code-examples/) · [API Keys](https://app.vectali.com/api) · [Pricing](https://vectali.com/pricing/#api) · [For Agents](https://vectali.com/agents/)

## Run with npx

```sh
npx github:vectali/vectali-mcp
```

Once the package is published to npm, use `npx @vectali/mcp`.

## Client configuration

The server requires `VECTALI_API_KEY` in its environment at startup. Set `VECTALI_WORKSPACE_ROOTS` to enable uploads from specific local directories.

```json
{
  "mcpServers": {
    "vectali-local": {
      "command": "npx",
      "args": ["--yes", "github:vectali/vectali-mcp"],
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

## Limits & Billing

| Limit | Value |
| --- | --- |
| Input formats | PNG, JPG, GIF, BMP, WebP |
| Output formats | SVG, PDF, EPS, DXF |
| Max file size | 10 MiB |
| Max resolution | 4,000,000 pixels (4096 px max per side) |
| Billing | 3 free hosted trial conversions included; 1 credit per successful conversion, downloads are free |

- **Idempotent retries:** Every conversion accepts an `Idempotency-Key` (auto-generated UUID v4 if omitted). Reuse the same key and image bytes after an uncertain network error to avoid double-charging.
- **No automatic retries:** Failed requests raise a structured error with HTTP status, `X-Vectali-Request-Id`, and `Retry-After`.
- **Server-side only:** Keep `VECTALI_API_KEY` in server environment variables, never in browser code, prompts, or Git.
- **Safe transport defaults:** 260-second timeout, redirects disabled, and cookies ignored.

---

Apache-2.0 · Source & tests in [vectali/api-tooling](https://github.com/vectali/api-tooling) (`v0.3.1`).
