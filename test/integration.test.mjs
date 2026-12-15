import test from "node:test";
import assert from "node:assert/strict";
import { createServer as httpServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, inputSchemas, parseInput } from "../dist/server.js";
import Ajv2020 from "ajv/dist/2020.js";
import {
  mkdtemp,
  mkdir,
  writeFile,
  rm,
  symlink,
  truncate,
  readFile,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const uuid4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const id = "123e4567-e89b-42d3-a456-426614174000";

test("MCP initializes over stdio through its bin symlink", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "vectali-mcp-bin-"));
  const client = new Client({ name: "vectali-bin-test", version: "1.0.0" });
  t.after(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });
  const bin = join(dir, "vectali-mcp");
  await symlink(resolve("dist/server.js"), bin);
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [bin],
      env: { VECTALI_API_KEY: "test-only" },
    }),
  );
  assert.equal(client.getServerVersion().name, "vectali-local");
});

test("MCP initialize/list/call, multipart, binary resources and no billing operations", async (t) => {
  const requests = [];
  const keys = [];
  const dir = await mkdtemp(join(tmpdir(), "vectali-mcp-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workspace = join(dir, "workspace"),
    other = join(dir, "workspace-other");
  await mkdir(workspace);
  await mkdir(other);
  for (const root of [workspace, other])
    await writeFile(join(root, "sticker.png"), Buffer.from([0, 127, 255]));
  await symlink(join(other, "sticker.png"), join(workspace, "escape.png"));
  await symlink(other, join(workspace, "escape-dir"));
  await writeFile(join(workspace, "oversize.png"), "");
  await truncate(join(workspace, "oversize.png"), 10485761);
  await writeFile(join(workspace, "empty.png"), "");

  const http = httpServer(async (req, res) => {
    requests.push(req.url);
    assert.equal(
      req.headers.authorization,
      req.url === "/health" ? undefined : "Bearer test-only",
    );

    if (req.url === "/api/v1/vectorize") {
      keys.push(req.headers["idempotency-key"]);
      const chunks = [];

      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks);
      assert.ok(body.includes(Buffer.from([0, 127, 255])));
      const form = await new Response(body, {
        headers: { "Content-Type": req.headers["content-type"] },
      }).formData();
      assert.deepEqual(
        Object.fromEntries([...form].filter(([name]) => name !== "image")),
        req.headers["idempotency-key"] === "request-mcp-123"
          ? {
              remove_background: "graphic",
              remove_checkerboard: "false",
              enhance: "clean2x",
              palette: "#1A2B3C,#FF5500",
              geometric_snap: "cad",
              store: "false",
            }
          : {},
      );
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
          background_path: "deterministic_solid",
          enhance_path: "clean2x",
          checkerboard_detected: false,
          stored: false,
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
  const server = createServer(
    "test-only",
    `http://127.0.0.1:${http.address().port}`,
    { workspaceRoots: [workspace] },
  );
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({
    name: "vectali-integration-test",
    version: "1.0.0",
  });
  await client.connect(clientTransport);
  t.after(() => client.close());
  const manifest = JSON.parse(
    await readFile(new URL("../package.json", import.meta.url), "utf8"),
  );
  assert.equal(client.getServerVersion().version, manifest.version);
  const listed = await client.listTools();
  const ajv = new Ajv2020({ strict: false, validateFormats: false });
  const examples = {
    health: [{}, { extra: true }],
    getAllowance: [{}, { extra: true }],
    getVector: [
      { path: { conversion_id: id, format: "pdf" } },
      { path: { conversion_id: "../x", format: "pdf" } },
      { path: { conversion_id: id, format: "txt" } },
    ],
    convertImage: [
      { body: { image: { content: "AH//" } } },
      { body: { image: { path: "sticker.png" } } },
      { body: { image: { content: "AH//" } }, headers: {} },
      {
        body: { image: { content: "AH//" } },
        idempotency_key: "request-mcp-123",
      },
      {
        body: { image: { content: "AH//" } },
        headers: { "idempotency-key": "request-mcp-123" },
      },
      { body: { image: "AH//" } },
      { body: { image: { content: "AH//", path: "sticker.png" } } },
      { body: { image: { content: "invalid!" } } },
      { body: { image: { content: "AH//", extra: true } } },
      { body: { image: { content: "AH//" } }, idempotency_key: "short" },
      { body: { image: { path: "" } } },
    ],
  };
  for (const tool of listed.tools) {
    assert.deepEqual(tool.inputSchema, inputSchemas[tool.name]);
    const validate = ajv.compile(tool.inputSchema);
    for (const example of examples[tool.name]) {
      if (validate(example))
        assert.doesNotThrow(() => parseInput(tool.name, example));
      else
        assert.throws(
          () => parseInput(tool.name, example),
          /Invalid tool arguments/,
        );
    }
  }
  assert.deepEqual(listed.tools.map((t) => t.name).sort(), [
    "convertImage",
    "getAllowance",
    "getVector",
    "health",
  ]);
  assert.equal(
    (await client.callTool({ name: "health", arguments: {} })).structuredContent
      .ok,
    true,
  );
  assert.equal(
    (await client.callTool({ name: "getAllowance", arguments: {} }))
      .structuredContent.apiCredits.available,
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
      body: {
        remove_background: "graphic",
        remove_checkerboard: false,
        enhance: "clean2x",
        palette: "#1A2B3C,#FF5500",
        geometric_snap: "cad",
        store: false,
        image: {
          content: "AH//",
          filename: "sticker.png",
          contentType: "image/png",
        },
      },
      headers: { "idempotency-key": "request-mcp-123" },
    },
  });

  assert.notEqual(converted.isError, true);
  assert.equal(converted.structuredContent.conversion_id, id);
  assert.equal(
    converted.structuredContent.background_path,
    "deterministic_solid",
  );
  assert.equal(converted.structuredContent.enhance_path, "clean2x");
  assert.equal(converted.structuredContent.checkerboard_detected, false);
  assert.equal(converted.structuredContent.stored, false);

  const downloaded = await client.callTool({
    name: "getVector",
    arguments: { path: { conversion_id: id, format: "pdf" } },
  });

  assert.notEqual(downloaded.isError, true);
  assert.deepEqual(
    Buffer.from(downloaded.content[0].resource.blob, "base64"),
    Buffer.from([37, 80, 68, 70, 0, 128, 255]),
  );
  assert.equal(keys[0], "request-mcp-123");
  for (const args of [
    { body: { image: { content: "AH//" } } },
    { body: { image: { path: "sticker.png" } } },
    {
      body: { image: { path: join(workspace, "sticker.png") } },
      idempotency_key: "request-mcp-456",
    },
    { body: { image: { content: "AH//" } }, headers: {} },
  ]) {
    const converted = await client.callTool({
      name: "convertImage",
      arguments: args,
    });
    assert.notEqual(converted.isError, true, JSON.stringify(converted));
  }
  assert.match(keys[1], uuid4);
  assert.match(keys[2], uuid4);
  assert.equal(keys[3], "request-mcp-456");
  assert.match(keys[4], uuid4);
  assert.notEqual(keys[1], keys[2]);
  for (const path of [
    "../workspace-other/sticker.png",
    join(other, "sticker.png"),
    "escape.png",
    "escape-dir/sticker.png",
    "oversize.png",
    "empty.png",
    ".",
    "missing.png",
  ]) {
    const rejected = await client.callTool({
      name: "convertImage",
      arguments: { body: { image: { path } } },
    });
    assert.equal(rejected.isError, true, path);
  }
  assert.equal(requests.length, 8); // Rejected files never reach the API.

  const disabled = createServer(
    "test-only",
    `http://127.0.0.1:${http.address().port}`,
  );
  const [disabledClientTransport, disabledServerTransport] =
    InMemoryTransport.createLinkedPair();
  await disabled.connect(disabledServerTransport);
  const disabledClient = new Client({
    name: "disabled-files-test",
    version: "1.0.0",
  });
  await disabledClient.connect(disabledClientTransport);
  t.after(() => disabledClient.close());
  const rejected = await disabledClient.callTool({
    name: "convertImage",
    arguments: { body: { image: { path: join(workspace, "sticker.png") } } },
  });
  assert.equal(rejected.isError, true);
  assert.equal(requests.length, 8);
  assert.throws(() =>
    createServer("test-only", undefined, { workspaceRoots: ["relative"] }),
  );
});
