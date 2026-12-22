/**
 * 项目全局配置与默认常量模块（数据配置层）
 *
 * 集中管理驱动路径、MCP 服务标识、后台静默默认参数与备份目录位置，
 * 让业务服务和各 Agent 适配器只依赖配置数据，降低模块间耦合。
 */
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 项目根目录绝对路径 */
export const PROJECT_ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));

/**
 * CuaFast 全局核心配置对象
 * 后续若需调整服务名、启动参数或静默策略，只需修改此处即可全局生效。
 */
export const CUAFAST_CONFIG = Object.freeze({
  /** 注册到各 Agent 中的 MCP 服务唯一名称 */
  mcpServerName: "cua-fast",

  /** 快捷指令与技能目录名称（对应 /cua） */
  skillName: "cua",

  /** 编译生成的加速版驱动可执行文件绝对路径 */
  driverExePath: path.join(PROJECT_ROOT, "dist", "cua-fast", "cua-driver.exe"),

  /** 命令行直调脚本绝对路径（作为无 MCP 环境下的降级入口） */
  cliScriptPath: path.join(PROJECT_ROOT, "bin", "cua-cli.js"),

  /** 项目内导出的 MCP JSON 模板路径 */
  distMcpJsonPath: path.join(PROJECT_ROOT, "dist", "cua-fast", "mcp.json"),

  /** 项目内导出的 Codex TOML 模板路径 */
  distCodexTomlPath: path.join(PROJECT_ROOT, "dist", "cua-fast", "codex.toml"),

  /** 修改外部 Agent 配置文件前保存备份的本地目录（位于 dist 下，不污染 Git） */
  backupRootDir: path.join(PROJECT_ROOT, "dist", "cua-work", "agent-backups"),

  /**
   * 驱动启动参数列表：
   * - mcp: 启动 stdio MCP 协议服务
   * - --direct: 由当前进程直接持有运行态，避免额外拉起常驻进程
   * - --cursor-reduced-motion on: 开启低动效模式，避免多余光标动画打扰
   */
  driverArgs: Object.freeze(["mcp", "--direct", "--cursor-reduced-motion", "on"]),

  /**
   * 驱动进程运行环境变量：
   * 关闭遥测与联网更新检查，保证本地启动快且静默。
   */
  driverEnv: Object.freeze({
    CUA_DRIVER_RS_UPDATE_CHECK: "false",
    CUA_TELEMETRY: "0",
    DO_NOT_TRACK: "1",
  }),

  /**
   * 后台静默模式写入驱动持久化配置的参数集合：
   * 关闭虚拟光标的徽章、浮动、光晕与旋转，最大程度减少屏幕视觉打扰。
   */
  silentDriverSettings: Object.freeze({
    "cursor.badges": "off",
    "cursor.float": "off",
    "cursor.halo": "off",
    "cursor.rotate": "off",
  }),

  /**
   * 写入单文件规则（如 CLAUDE.md / AGENTS.md）时的幂等区块标记，
   * 便于后续重复更新或一键无损卸载。
   */
  ruleMarkers: Object.freeze({
    start: "<!-- CUAFAST-ROUTING-START -->",
    end: "<!-- CUAFAST-ROUTING-END -->",
  }),

  /**
   * 写入 Codex config.toml 时的幂等区块标记。
   */
  tomlMarkers: Object.freeze({
    start: "# >>> CuaFast",
    end: "# <<< CuaFast",
  }),
});

/**
 * 获取当前操作系统的用户主目录路径。
 *
 * @returns {string} 用户主目录绝对路径
 */
export function getUserHomeDir() {
  return os.homedir();
}

/**
 * 构建标准 JSON 格式的 MCP Server 定义对象（适用于 Antigravity / Claude Code / Cursor 等）。
 *
 * @returns {{ command: string, args: string[], env: Record<string, string> }} 标准 MCP 服务配置
 */
export function buildJsonMcpServerEntry() {
  return {
    command: CUAFAST_CONFIG.driverExePath,
    args: [...CUAFAST_CONFIG.driverArgs],
    env: { ...CUAFAST_CONFIG.driverEnv },
  };
}

/**
 * 构建 Codex 使用的 TOML 格式 MCP 区块文本。
 * 采用单引号字面量路径，避免 Windows 反斜杠转义出错。
 *
 * @returns {string} 带起止标记的 TOML 配置片段
 */
export function buildCodexTomlBlock() {
  const argsText = CUAFAST_CONFIG.driverArgs.map((arg) => `'${arg}'`).join(", ");
  const envLines = Object.entries(CUAFAST_CONFIG.driverEnv)
    .map(([key, value]) => `${key} = '${value}'`)
    .join("\n");

  return [
    CUAFAST_CONFIG.tomlMarkers.start,
    `[mcp_servers.${CUAFAST_CONFIG.mcpServerName}]`,
    `command = '${CUAFAST_CONFIG.driverExePath}'`,
    `args = [${argsText}]`,
    "",
    `[mcp_servers.${CUAFAST_CONFIG.mcpServerName}.env]`,
    envLines,
    CUAFAST_CONFIG.tomlMarkers.end,
  ].join("\n");
}
