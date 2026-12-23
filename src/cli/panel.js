#!/usr/bin/env node
/**
 * CuaFast 本地控制面板启动入口（CLI 层）
 *
 * 用法：
 * - `npm run panel`                在 http://127.0.0.1:47821 启动极简本地状态与控制面板
 * - `npm run panel -- --port 8090` 指定监听端口
 * - `npm run panel -- --open`      启动后自动用默认浏览器打开面板
 */
import { spawn } from "node:child_process";
import { startControlPanelServer } from "../services/panel-server.js";

/**
 * 解析 CLI 参数中的端口号与自动打开选项。
 *
 * @param {string[]} argv 命令行参数数组
 * @returns {{ port: number, openBrowser: boolean }} 解析结果
 */
function parseArgs(argv) {
  let port = 47821;
  let openBrowser = false;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--open") {
      openBrowser = true;
    } else if (argv[i] === "--port" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
        port = parsed;
      }
      i += 1;
    }
  }
  return { port, openBrowser };
}

/**
 * 主启动函数：拉起控制面板 HTTP 服务并按需打开浏览器。
 */
async function main() {
  const { port, openBrowser } = parseArgs(process.argv.slice(2));
  const { url } = await startControlPanelServer({ port });
  console.log(`CuaFast 本地控制面板已启动：${url}`);
  console.log("快捷键提示：任意时刻按 Ctrl + Alt + Pause 或 Ctrl + Alt + F12 可立即急停。");

  if (openBrowser && process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  }
}

main().catch((err) => {
  console.error("控制面板启动失败：", err instanceof Error ? err.message : err);
  process.exit(1);
});
