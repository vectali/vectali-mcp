import test from "node:test";
import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../dist/server.js";

const id = "123e4567-e89b-42d3-a456-426614174000";

test("MCP initialize/list/call, multipart, binary resources and no billing operations", async (t) => {
  const requests = [];

  const http = httpServer(async (req, res) => {
    requests.push(req.url);
    assert.equal(req.headers.authorization, "Bearer test-only");

    if (req.url === "/api/v1/vectorize") {
      assert.equal(req.headers["idempotency-key"], "request-mcp-123");
      const chunks = [];

      for await (const c of req) chunks.push(c);
      assert.ok(Buffer.concat(chunks).includes(Buffer.from([0, 127, 255])));
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          conversion_id: id,
          svg: "<svg/>",
          format: "svg",
          paths: 1,
          processing_ms: 2,
          optimized_bytes: 6,
          allowance_used_this_call: 1,
        }),
      );

      return;
    }

    if (req.url.endsWith("/pdf")) {
      res.setHeader("Content-Type", "application/pdf");
      res.end(Buffer.from([37, 80, 68, 70, 0, 128, 255]));

      return;
    }

    res.setHeader("Content-Type", "application/json");
    res.end(
      req.url === "/health"
        ? '{"ok":true}'
        : '{"mode":"test","apiCredits":{"available":4},"apiStarter":{"remaining":0}}',
    );
  });

  await new Promise((r) => http.listen(0, "127.0.0.1", r));
  t.after(() => http.close());
  const server = createServer("test-only", `http://127.0.0.1:${http.address().port}`);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "vectali-integration-test", version: "1.0.0" });
  await client.connect(clientTransport);
  t.after(() => client.close());
  const listed = await client.listTools();
  assert.deepEqual(listed.tools.map((t) => t.name).sort(), [
    "convertImage",
    "getAllowance",
    "getVector",
    "health",
  ]);
  assert.equal(
    (await client.callTool({ name: "health", arguments: {} })).structuredContent.ok,
    true,
  );
  assert.equal(
    (await client.callTool({ name: "getAllowance", arguments: {} })).structuredContent.apiCredits
      .available,
    4,
  );

  const bad = await client.callTool({
    name: "convertImage",
    arguments: { body: { image: { content: "file:///private/image.png" } } },
  });

  assert.equal(bad.isError, true);

  const converted = await client.callTool({
    name: "convertImage",
    arguments: {
      body: { image: { content: "AH//", filename: "sticker.png", contentType: "image/png" } },
      headers: { "idempotency-key": "request-mcp-123" },
    },
  });

  assert.notEqual(converted.isError, true);
  assert.equal(converted.structuredContent.conversion_id, id);

  const downloaded = await client.callTool({
    name: "getVector",
    arguments: { path: { conversion_id: id, format: "pdf" } },
  });

  assert.notEqual(downloaded.isError, true);
  assert.deepEqual(
    Buffer.from(downloaded.content[0].resource.blob, "base64"),
    Buffer.from([37, 80, 68, 70, 0, 128, 255]),
  );
  assert.equal(requests.length, 4);
});
