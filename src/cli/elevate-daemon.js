#!/usr/bin/env node
/**
 * CuaFast 管理员提权守护与急停管理 CLI 入口（CLI 层）
 *
 * 用法：
 * - `npm run daemon:admin`  以管理员权限（UAC）启动共享常驻守护进程，用于操控高权限软件
 * - `npm run daemon:status` 查看当前运行中的驱动进程、急停状态与配置路径
 * - `npm run daemon:stop`   安全停止当前运行中的本项目驱动进程
 */
import {
  collectRuntimeStatus,
  launchElevatedDaemon,
  stopAllDriverDaemons,
} from "../services/elevation.js";

/**
 * 解析命令行参数并执行对应的守护进程管理动作。
 */
function main() {
  const args = new Set(process.argv.slice(2));
  if (args.has("--status")) {
    const status = collectRuntimeStatus();
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  if (args.has("--stop")) {
    const { stoppedPids } = stopAllDriverDaemons();
    console.log(
      stoppedPids.length > 0
        ? `已停止运行中的驱动进程 PID: ${stoppedPids.join(", ")}`
        : "当前没有运行中的 CuaFast 驱动进程。",
    );
    return;
  }
  const result = launchElevatedDaemon();
  console.log(result.message);
}

main();
