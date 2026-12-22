import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const driverExe = path.resolve(root, "dist", "cua-fast", "cua-driver.exe");

async function readArguments(raw) {
  if (!raw) return {};
  const text = raw === "-"
    ? fs.readFileSync(0, "utf8").replace(/^\uFEFF/, "")
    : raw;
  const parsed = JSON.parse(text.trim() || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("参数必须是 JSON 对象");
  }
  return parsed;
}

async function discover(client) {
  const tools = [];
  const seen = new Set();
  let cursor;
  do {
    if (seen.has(cursor)) throw new Error("Cua 返回重复的工具列表游标");
    seen.add(cursor);
    const page = await client.listTools({ cursor }, { timeout: 5000 });
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  return tools;
}

async function check(client, tools) {
  const names = new Set(tools.map(tool => tool.name));
  if (!names.has("get_guide")) {
    throw new Error("MCP 已连接，但当前工具列表没有 get_guide，无法试调指南");
  }
  const guide = await client.callTool(
    { name: "get_guide", arguments: { topic: "overview" } },
    undefined,
    { timeout: 5000 },
  );
  if (guide.isError || !guide.content.some(part => part.type === "text" && part.text.trim())) {
    throw new Error("Cua 指南试调用失败");
  }
  return { ok: true, server: client.getServerVersion(), transport: "stdio", toolCount: names.size };
}

async function main() {
  if (!fs.statSync(driverExe, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`未找到驱动 ${driverExe}，请先运行 npm run build。`);
  }
  const [action, name, raw] = process.argv.slice(2);
  const valid = action === "--call"
    ? process.argv.length <= 5 && name && !name.startsWith("-")
    : ["--tools", "--check"].includes(action) && process.argv.length === 3;
  if (!valid) {
    throw new Error("用法：node bin/cua-cli.js --check | --tools | --call <工具名> [JSON|-]");
  }
  const input = action === "--call" ? await readArguments(raw) : undefined;
  const client = new Client({ name: "cua-fast-cli", version: "0.1.0" });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      key.startsWith("CUA_DRIVER_") ||
      ["CUA_HOME", "CUA_TELEMETRY", "CUA_TELEMETRY_ENABLED", "DO_NOT_TRACK"].includes(key),
    ),
  );
  env.CUA_DRIVER_RS_UPDATE_CHECK = "false";
  const transport = new StdioClientTransport({ command: driverExe, args: ["mcp", "--direct"], env });
  try {
    await client.connect(transport, { timeout: 5000 });
    let result;
    if (action === "--call") {
      result = await client.callTool({ name, arguments: input }, undefined, { timeout: 130000 });
      if (result.isError) process.exitCode = 1;
    } else {
      const tools = await discover(client);
      result = action === "--check" ? await check(client, tools) : { tools };
    }
    process.stdout.write(JSON.stringify(result) + "\n");
  } finally {
    await client.close();
  }
}

main().catch(err => {
  process.stderr.write((err?.message || String(err)) + "\n");
  process.exit(1);
});
