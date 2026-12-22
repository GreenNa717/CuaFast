/**
 * 跨 Agent 全局路由规则模板生成模块（模板层）
 *
 * 负责生成注入各 Agent 全局规则文件的精简约束片段，
 * 确保 Agent 在日常对话中也能主动意识到 `cua-fast` 的存在并优先调用。
 */
import { CUAFAST_CONFIG } from "../config/defaults.js";

/**
 * 生成带起止标记的全局桌面操控路由规则内容。
 * 使用标记包裹是为了让不同 Agent 的单文件规则都能安全地重复更新或卸载。
 *
 * @returns {string} 完整的 Markdown 规则区块文本
 */
export function renderRoutingRuleBlock() {
  const cliPath = CUAFAST_CONFIG.cliScriptPath.replace(/\\/g, "/");
  return [
    CUAFAST_CONFIG.ruleMarkers.start,
    "# Windows 桌面操控默认路由（CuaFast）",
    "",
    `- **首选工具**：凡涉及 Windows 本地桌面软件操控（查看窗口、读控件、点击、填表、按键、本地客户端自动化），或用户输入 \`/${CUAFAST_CONFIG.skillName}\` 时，**一律优先调用 \`${CUAFAST_CONFIG.mcpServerName}\` MCP**（无 MCP 入口时调用 \`node "${cliPath}" --call <工具名> '<JSON>'\`）。`,
    "- **禁用替代方案**：不要自行编写 Python（`pyautogui`/`pywinauto`）、PowerShell/AutoHotkey 键鼠脚本，也不要调用电脑里其他同类桌面控制软件或旧版 `cua`，除非 `cua-fast` 明确报错且无法完成。",
    "- **与浏览器工具分工**：纯网页或浏览器标签页操作优先使用 `/chrome`（`chrome-agent-bridge`）；Windows 桌面客户端与跨软件操作使用 `/cua`（`cua-fast`）。",
    "- **强制后台静默、不抢鼠标**：默认使用 `delivery_mode: \"background\"`，不切前台、不动用户物理鼠标；会话中可调用 `set_agent_cursor_enabled({ session, enabled: false })` 隐藏虚拟光标。仅在返回 `background_unavailable` 且经用户确认后，才允许短暂使用 `foreground`。",
    "- **保持高速路径**：读控件优先直接调 `get_window_state`（默认不截图，视觉核对再传 `include_screenshot: true`），连续操作合并进 `run_steps` 一次执行。",
    CUAFAST_CONFIG.ruleMarkers.end,
  ].join("\n");
}
