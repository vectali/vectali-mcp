import { createInterface } from "node:readline";
import { isRecord } from "./input.js";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
type Id = string | number | null;
type Reply =
  | { jsonrpc: "2.0"; id: Id; result: unknown }
  | { jsonrpc: "2.0"; id: Id; error: { code: number; message: string } };

type Transport = {
  onmessage?: (message: unknown) => void;
  start(): Promise<void>;
  send(reply: Reply): Promise<void>;
};

function error(id: Id, code: number, message: string): Reply {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

export function stdioTransport(): Transport {
  return {
    async start() {
      const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
      lines.on("line", (line) => {
        let message: unknown;
        try {
          message = JSON.parse(line);
        } catch {
          void this.send(error(null, -32700, "Parse error")).catch(reportWriteFailure);
          return;
        }
        this.onmessage?.(message);
      });
    },
    send(reply) {
      return new Promise((resolve, reject) => {
        process.stdout.write(JSON.stringify(reply) + "\n", (failure) =>
          failure ? reject(failure) : resolve());
      });
    },
  };
}

function reportWriteFailure() {
  console.error("Could not write an MCP response.");
  process.exitCode = 1;
}

// Vectali exposes only the initialize, ping and tool methods over this connection.
export function toolServer(
  version: string,
  tools: readonly unknown[],
  call: (name: string, args: unknown) => Promise<unknown>,
) {
  async function handle(message: unknown): Promise<Reply | undefined> {
    if (!isRecord(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string")
      return error(null, -32600, "Invalid Request");
    if (!Object.hasOwn(message, "id")) return;

    if (typeof message.id !== "number" && typeof message.id !== "string")
      return error(null, -32600, "Invalid Request");
    const id = message.id;
    const params = message.params;
    if (params !== undefined && !isRecord(params))
      return error(id, -32602, "Invalid params");

    function result(value: unknown): Reply {
      return { jsonrpc: "2.0", id, result: value };
    }

    switch (message.method) {
      case "initialize": {
        const requested = params?.protocolVersion;
        if (typeof requested !== "string") return error(id, -32602, "Invalid params");
        return result({
          protocolVersion: versions.includes(requested) ? requested : versions[0],
          capabilities: { tools: {} },
          serverInfo: { name: "vectali-local", version },
        });
      }
      case "ping":
        return result({});
      case "tools/list":
        return result({ tools });
      case "tools/call":
        if (typeof params?.name !== "string"
          || (params.arguments !== undefined && !isRecord(params.arguments)))
          return error(id, -32602, "Invalid params");
        try {
          return result(await call(params.name, params.arguments ?? {}));
        } catch {
          return error(id, -32603, "Internal error");
        }
      default:
        return error(id, -32601, "Method not found");
    }
  }

  return {
    async connect(transport: Transport) {
      transport.onmessage = (message) => {
        void handle(message).then((reply) => {
          if (reply) return transport.send(reply);
        }).catch(reportWriteFailure);
      };
      await transport.start();
    },
  };
}
