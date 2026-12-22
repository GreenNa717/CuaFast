/**
 * CuaFast 一键多 Agent 接入命令行入口（CLI 层）
 *
 * 支持命令：
 * - `node src/cli/setup-agents.js`              一键安装/更新本机所有已检测到的 Agent，并开启驱动后台静默配置
 * - `node src/cli/setup-agents.js --status`     查看本机所有 Agent 的 CuaFast 接入状态
 * - `node src/cli/setup-agents.js --uninstall`  一键无损移除已写入的配置与 /cua 技能
 * - `node src/cli/setup-agents.js --no-silent`  仅同步配置，不修改驱动的持久化光标特效设置
 */
import { createAgentAdapters } from "../adapters/registry.js";
import {
  applySilentDriverSettings,
  checkDriverHealth,
  syncDistConfigTemplates,
} from "../services/driver-config.js";

/**
 * 解析命令行选项参数。
 *
 * @param {string[]} argv 命令行参数数组
 * @returns {{ mode: "install" | "status" | "uninstall", applySilent: boolean }} 解析结果
 */
function parseCliArgs(argv) {
  const flags = new Set(argv);
  const allowed = new Set(["--status", "--uninstall", "--no-silent"]);
  for (const flag of flags) {
    if (!allowed.has(flag)) {
      throw new Error(`未知参数：${flag}。支持：--status | --uninstall | --no-silent`);
    }
  }
  if (flags.has("--status") && flags.has("--uninstall")) {
    throw new Error("--status 与 --uninstall 不能同时使用");
  }
  const mode = flags.has("--status")
    ? "status"
    : flags.has("--uninstall")
      ? "uninstall"
      : "install";
  return { mode, applySilent: !flags.has("--no-silent") };
}

/**
 * 将单条状态布尔值格式化为易读中文标记。
 *
 * @param {boolean | null} flag 状态值（null 表示该 Agent 不涉及此项）
 * @returns {string} 可读标记
 */
function formatFlag(flag) {
  if (flag === null) return "-";
  return flag ? "已接入" : "未接入";
}

/**
 * 执行 `--status` 状态巡检并输出清晰表格摘要。
 *
 * @param {ReturnType<typeof createAgentAdapters>} adapters 适配器列表
 * @returns {void}
 */
function runStatus(adapters) {
  console.log("=== CuaFast 各 Agent 接入状态 ===");
  for (const adapter of adapters) {
    const info = adapter.status();
    const detectedText = info.detected ? "已安装" : "未检测到";
    console.log(
      `- ${info.name} [${detectedText}] | MCP: ${formatFlag(info.mcp)} | 路由规则: ${formatFlag(info.rule)} | /cua 技能: ${formatFlag(info.skill)}`,
    );
  }
}

/**
 * 执行一键安装/同步流程：
 * 1. 校验本地驱动健康状态
 * 2. 同步 `dist/cua-fast` 导出配置模板
 * 3. 可选写入驱动持久化静默配置
 * 4. 逐个接入本机检测到的 Agent
 *
 * @param {ReturnType<typeof createAgentAdapters>} adapters 适配器列表
 * @param {boolean} applySilent 是否开启驱动静默配置
 * @returns {void}
 */
function runInstall(adapters, applySilent) {
  const health = checkDriverHealth();
  console.log(`驱动握手正常（可用工具数：${health.toolCount}）`);

  syncDistConfigTemplates();

  if (applySilent) {
    applySilentDriverSettings();
    console.log("已写入驱动后台静默设置（已关闭虚拟光标徽章、浮动、光晕与旋转）");
  }

  const detectedAdapters = adapters.filter((adapter) => adapter.detect());
  if (detectedAdapters.length === 0) {
    console.log("未检测到支持的本地 Agent 目录，仅更新了项目内导出配置。");
    return;
  }

  console.log("=== 开始同步本机 Agent ===");
  for (const adapter of detectedAdapters) {
    const result = adapter.install();
    console.log(`- ${result.name}：${result.actions.join(" / ")}`);
  }
  console.log("全部同步完成。重启各 Agent 或开新对话后，直接输入 /cua 即可使用。");
}

/**
 * 执行一键无损卸载流程，仅移除本工具写入的配置与技能。
 *
 * @param {ReturnType<typeof createAgentAdapters>} adapters 适配器列表
 * @returns {void}
 */
function runUninstall(adapters) {
  console.log("=== 开始卸载 CuaFast Agent 接入配置 ===");
  for (const adapter of adapters) {
    if (!adapter.detect()) continue;
    const result = adapter.uninstall();
    const summary = result.actions.length ? result.actions.join(" / ") : "无残留";
    console.log(`- ${result.name}：${summary}`);
  }
  console.log("卸载完成。");
}

/**
 * CLI 主入口函数。
 *
 * @returns {void}
 */
function main() {
  const { mode, applySilent } = parseCliArgs(process.argv.slice(2));
  const adapters = createAgentAdapters();
  if (mode === "status") {
    runStatus(adapters);
  } else if (mode === "uninstall") {
    runUninstall(adapters);
  } else {
    runInstall(adapters, applySilent);
  }
}

try {
  main();
} catch (error) {
  console.error(error?.message || String(error));
  process.exit(1);
}
