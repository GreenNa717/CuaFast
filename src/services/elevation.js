/**
 * 驱动运行态观测、急停标记控制与管理员提权守护服务模块（服务层）
 *
 * 集中封装面向本机 Windows 环境的系统级操作，保持与 CLI 和 Web 控制面板完全解耦：
 * 1. 查询当前驱动主目录（遵循 `CUA_DRIVER_RS_HOME` / `CUA_HOME` 隔离）与配置文件路径
 * 2. 读写全局急停标记文件 `emergency_stop.flag`（跨所有驱动进程即时生效）
 * 3. 查询正在运行的本项目 `cua-driver.exe` 进程清单（含 PID、命令行与启动时间）
 * 4. 以管理员权限（UAC）启动共享常驻守护进程，突破 UIPI 限制操控高权限软件
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { CUAFAST_CONFIG, getUserHomeDir } from "../config/defaults.js";
import { isDriverExecutableReady, stopRunningDriverProcesses } from "./driver-config.js";

/**
 * 解析当前生效的 CuaFast 驱动状态主目录（优先读取隔离环境变量，默认回退 `~/.cua-driver`）。
 *
 * @returns {string} 驱动主目录绝对路径
 */
export function resolveDriverHomeDir() {
  const fromEnv = process.env.CUA_DRIVER_RS_HOME || process.env.CUA_HOME;
  if (fromEnv && fromEnv.trim()) {
    return path.resolve(fromEnv.trim());
  }
  return path.join(getUserHomeDir(), ".cua-driver");
}

/**
 * 获取全局急停标记文件（`emergency_stop.flag`）的绝对路径。
 *
 * @returns {string} 急停标记文件路径
 */
export function getEmergencyStopFlagPath() {
  return path.join(resolveDriverHomeDir(), "emergency_stop.flag");
}

/**
 * 获取驱动持久化配置文件（`config.json`）的绝对路径。
 *
 * @returns {string} 配置文件路径
 */
export function getDriverConfigPath() {
  return path.join(resolveDriverHomeDir(), "config.json");
}

/**
 * 读取当前全局急停状态（判断 `emergency_stop.flag` 是否存在）。
 *
 * @returns {{ active: boolean, flagPath: string, reason: string | null }} 急停状态对象
 */
export function readEmergencyStopState() {
  const flagPath = getEmergencyStopFlagPath();
  if (!fs.existsSync(flagPath)) {
    return { active: false, flagPath, reason: null };
  }
  let reason = "由本地控制面板触发";
  try {
    const raw = fs.readFileSync(flagPath, "utf8").trim();
    if (raw) {
      reason = raw;
    }
  } catch {
    // 忽略读取异常，文件存在即视为急停开启
  }
  return { active: true, flagPath, reason };
}

/**
 * 开启或解除全局急停标记（跨进程对所有正在运行的 `cua-driver.exe` 立即生效）。
 *
 * @param {boolean} active `true` 立即开启急停；`false` 解除急停恢复运行
 * @param {string} [reason="用户主动触发急停"] 急停说明文字
 * @returns {{ active: boolean, flagPath: string, reason: string | null }} 更新后的状态
 */
export function setEmergencyStopState(active, reason = "用户主动触发急停") {
  const flagPath = getEmergencyStopFlagPath();
  if (active) {
    fs.mkdirSync(path.dirname(flagPath), { recursive: true });
    fs.writeFileSync(flagPath, `${new Date().toISOString()} | ${reason}\n`, "utf8");
    return { active: true, flagPath, reason };
  }
  if (fs.existsSync(flagPath)) {
    fs.rmSync(flagPath, { force: true });
  }
  return { active: false, flagPath, reason: null };
}

/**
 * 读取 `~/.cua-driver/config.json` 中的持久化配置对象（文件不存在时返回空对象）。
 *
 * @returns {Record<string, unknown>} 驱动配置键值对象
 */
export function readDriverConfigJson() {
  const configPath = getDriverConfigPath();
  if (!fs.existsSync(configPath)) {
    return {};
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * 将局部更新合并写入 `~/.cua-driver/config.json`，避免覆盖其他既有配置项。
 *
 * @param {Record<string, unknown>} patch 要合并写入的配置项
 * @returns {Record<string, unknown>} 合并保存后的完整配置对象
 */
export function mergeDriverConfigJson(patch) {
  const configPath = getDriverConfigPath();
  const current = readDriverConfigJson();
  const next = { ...current, ...patch };
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

/**
 * 检查当前 Node 进程本身是否处于 Windows 管理员权限下。
 *
 * @returns {boolean} 是管理员权限返回 true
 */
export function isCurrentProcessElevated() {
  if (process.platform !== "win32") {
    return false;
  }
  try {
    const out = execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
      ],
      { encoding: "utf8", windowsHide: true },
    ).trim();
    return out.toLowerCase() === "true";
  } catch {
    return false;
  }
}

/**
 * 枚举当前系统里属于本项目的 `cua-driver.exe` 运行进程列表。
 *
 * @returns {Array<{ pid: number, commandLine: string, mode: string }>} 运行中的驱动进程列表
 */
export function listRunningDriverProcesses() {
  if (process.platform !== "win32") {
    return [];
  }
  const escaped = CUAFAST_CONFIG.driverExePath.replace(/'/g, "''");
  const ps = [
    `$target = '${escaped}'`,
    "$procs = Get-CimInstance Win32_Process -Filter \"Name = 'cua-driver.exe'\" -ErrorAction SilentlyContinue |",
    "  Where-Object { $_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant() -eq $target.ToLowerInvariant()) } |",
    "  Select-Object ProcessId, CommandLine",
    "ConvertTo-Json -InputObject @($procs) -Compress",
  ].join("\n");
  try {
    const raw = execFileSync("powershell", ["-NoProfile", "-Command", ps], {
      encoding: "utf8",
      windowsHide: true,
    }).trim();
    if (!raw || raw === "null") {
      return [];
    }
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list
      .filter((item) => item && typeof item.ProcessId === "number")
      .map((item) => {
        const cmd = String(item.CommandLine || "");
        const mode = cmd.includes("daemon") ? "daemon" : cmd.includes("mcp") ? "mcp" : "other";
        return { pid: item.ProcessId, commandLine: cmd, mode };
      });
  } catch {
    return [];
  }
}

/**
 * 通过 Windows UAC（`Start-Process -Verb RunAs`）以管理员权限拉起常驻共享守护进程。
 * 提权后即可突破 UIPI 限制，操控任务管理器、管理员终端与系统安装向导等高权限窗口。
 *
 * @returns {{ launched: boolean, message: string }} 拉起结果
 */
export function launchElevatedDaemon() {
  if (process.platform !== "win32") {
    throw new Error("管理员提权守护仅支持 Windows 平台");
  }
  if (!isDriverExecutableReady()) {
    throw new Error(`未找到驱动可执行文件：${CUAFAST_CONFIG.driverExePath}，请先执行 npm run build`);
  }
  const exe = CUAFAST_CONFIG.driverExePath.replace(/'/g, "''");
  const script = [
    `Start-Process -FilePath '${exe}' -ArgumentList @('daemon', '--foreground') -Verb RunAs -WindowStyle Hidden`,
  ].join("\n");
  execFileSync("powershell", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  });
  return {
    launched: true,
    message: "已请求以管理员权限启动 CuaFast 共享守护进程（如弹出 UAC 确认框请点击“是”）。",
  };
}

/**
 * 汇总驱动整体运行状态，供 CLI 与本地控制面板复用。
 *
 * @returns {object} 聚合后的状态快照
 */
export function collectRuntimeStatus() {
  const config = readDriverConfigJson();
  const emergencyStop = readEmergencyStopState();
  const processes = listRunningDriverProcesses();
  return {
    driverReady: isDriverExecutableReady(),
    driverPath: CUAFAST_CONFIG.driverExePath,
    homeDir: resolveDriverHomeDir(),
    configPath: getDriverConfigPath(),
    elevatedShell: isCurrentProcessElevated(),
    emergencyStop,
    processes,
    settings: {
      cursorBadges: config["cursor.badges"] ?? "off",
      cursorFloat: config["cursor.float"] ?? "off",
      cursorHalo: config["cursor.halo"] ?? "off",
      cursorRotate: config["cursor.rotate"] ?? "off",
      cursorVisualMode:
        config["cursor.badges"] === "on" || config["cursor.halo"] === "on"
          ? "multi-cursor"
          : "silent",
      toolProfile: process.env.CUA_DRIVER_TOOL_PROFILE || "core",
      fastInput: process.env.CUA_DRIVER_FAST_INPUT !== "0",
      userYield: process.env.CUA_DRIVER_USER_YIELD !== "0",
      crossProcessLock: process.env.CUA_DRIVER_CROSS_PROCESS_LOCK !== "0",
    },
  };
}

/**
 * 停止本机所有运行中的本项目 `cua-driver.exe` 进程。
 *
 * @returns {{ stoppedPids: number[] }} 已停止的进程 PID 列表
 */
export function stopAllDriverDaemons() {
  const stoppedPids = stopRunningDriverProcesses(CUAFAST_CONFIG.driverExePath);
  return { stoppedPids };
}
