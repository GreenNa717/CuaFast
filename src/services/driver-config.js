/**
 * CuaFast 驱动配置、握手校验与运行进程管理服务模块（服务层）
 *
 * 复用现有 `cua-driver.exe` 与 `bin/cua-cli.js` 能力：
 * 1. 检测并自动关闭正在运行的本项目驱动进程（满足编译前自动关停规范）
 * 2. 写入驱动持久化静默配置（关闭虚拟光标特效，确保后台操作零视觉打扰）
 * 3. 同步更新项目内 `dist/cua-fast/mcp.json` 与 `dist/cua-fast/codex.toml` 模板
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import {
  buildCodexTomlBlock,
  buildJsonMcpServerEntry,
  CUAFAST_CONFIG,
} from "../config/defaults.js";
import { syncStandaloneFile } from "./file-store.js";

/**
 * 检查当前项目对应的加速版 `cua-driver.exe` 是否已经编译就绪。
 *
 * @returns {boolean} 可执行文件存在且为常规文件时返回 true
 */
export function isDriverExecutableReady() {
  return Boolean(fs.statSync(CUAFAST_CONFIG.driverExePath, { throwIfNoEntry: false })?.isFile());
}

/**
 * 检测并关闭正在运行的本项目 `cua-driver.exe` 进程，避免编译或替换可执行文件时发生占用冲突。
 * 仅精准匹配本仓库路径下的可执行文件，不误杀系统里其他无关进程。
 *
 * @param {string} [exePath=CUAFAST_CONFIG.driverExePath] 目标可执行文件完整路径
 * @returns {number[]} 被关闭的进程 PID 列表
 */
export function stopRunningDriverProcesses(exePath = CUAFAST_CONFIG.driverExePath) {
  if (process.platform !== "win32") {
    return [];
  }
  const escapedPath = exePath.replace(/'/g, "''");
  const script = [
    `$target = '${escapedPath}'`,
    "$procs = Get-CimInstance Win32_Process -Filter \"Name = 'cua-driver.exe'\" -ErrorAction SilentlyContinue |",
    "  Where-Object { $_.ExecutablePath -and ($_.ExecutablePath.ToLowerInvariant() -eq $target.ToLowerInvariant()) }",
    "$killed = @()",
    "foreach ($p in $procs) {",
    "  try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; $killed += $p.ProcessId } catch {}",
    "}",
    "ConvertTo-Json -InputObject $killed -Compress",
  ].join("\n");

  const output = execFileSync("powershell", ["-NoProfile", "-Command", script], {
    encoding: "utf8",
    windowsHide: true,
  }).trim();

  if (!output) {
    return [];
  }
  const parsed = JSON.parse(output);
  return Array.isArray(parsed) ? parsed : [parsed];
}

/**
 * 通过项目自带的 `bin/cua-cli.js` 调用单个 MCP 工具并返回解析后的 JSON 结果。
 *
 * @param {string} toolName MCP 工具名称（如 `set_config`、`get_config`）
 * @param {object} args 工具输入参数对象
 * @returns {object} 工具返回的完整 JSON 结构
 */
export function invokeDriverTool(toolName, args = {}) {
  const stdout = execFileSync(
    process.execPath,
    [CUAFAST_CONFIG.cliScriptPath, "--call", toolName, "-"],
    {
      input: JSON.stringify(args),
      encoding: "utf8",
      windowsHide: true,
    },
  );
  return JSON.parse(stdout);
}

/**
 * 验证驱动可执行文件与 MCP 握手是否正常。
 *
 * @returns {{ ok: boolean, toolCount: number, server?: object }} 握手结果摘要
 */
export function checkDriverHealth() {
  if (!isDriverExecutableReady()) {
    throw new Error(`未找到驱动可执行文件：${CUAFAST_CONFIG.driverExePath}，请先运行 npm run build`);
  }
  const stdout = execFileSync(process.execPath, [CUAFAST_CONFIG.cliScriptPath, "--check"], {
    encoding: "utf8",
    windowsHide: true,
  });
  return JSON.parse(stdout);
}

/**
 * 将后台静默视觉配置持久化写入 `cua-driver`（保存至 `~/.cua-driver/config.json`）。
 * 关掉虚拟光标的徽章、浮动、光晕和旋转，配合默认后台输入模式实现纯静默操控。
 *
 * @returns {{ applied: boolean, settings: Record<string, string> }} 写入状态与生效配置
 */
export function applySilentDriverSettings() {
  const settings = { ...CUAFAST_CONFIG.silentDriverSettings };
  invokeDriverTool("set_config", settings);
  return { applied: true, settings };
}

/**
 * 同步更新 `dist/cua-fast/mcp.json` 与 `dist/cua-fast/codex.toml` 模板文件，
 * 确保项目内导出的配置与一键接入脚本保持完全一致。
 *
 * @returns {{ mcpJsonChanged: boolean, codexTomlChanged: boolean }} 模板更新状态
 */
export function syncDistConfigTemplates() {
  const mcpJson = JSON.stringify(
    {
      mcpServers: {
        [CUAFAST_CONFIG.mcpServerName]: buildJsonMcpServerEntry(),
      },
    },
    null,
    2,
  );
  const mcpResult = syncStandaloneFile(CUAFAST_CONFIG.distMcpJsonPath, mcpJson);
  const codexResult = syncStandaloneFile(CUAFAST_CONFIG.distCodexTomlPath, buildCodexTomlBlock());
  return {
    mcpJsonChanged: mcpResult.changed,
    codexTomlChanged: codexResult.changed,
  };
}
