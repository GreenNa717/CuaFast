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
    "- **保持高速路径与核心内置能力**：",
    "  - 读控件优先直接调 `get_window_state`（默认不截图；视觉定位时按需用 `grid: true` 坐标网格、`region: {x,y,width,height}` 局部裁切、`image_format: \"jpeg\"` 轻量压缩与 `include_popups: true` 弹窗合成）。",
    "  - 确认点击/拖拽是否生效直接带 `detect_change: true`（本地毫秒级像素比对返回 `visual_change`，不必反复全屏截图）。",
    "  - 固定多步操作合并进 `run_steps`（整批单次切焦、结束自动归还焦点与鼠标）；包含循环、分支或读后即操作逻辑优先用内置 `run_script` 一次完成；输入中文或长文本时前台路径默认自动无痕剪贴板粘贴并还原原剪贴板。",
    "  - 多 Agent 并发前台操作由 Windows 系统级互斥锁自动排队且默认礼让用户鼠标（支持 `Ctrl+Alt+Pause`/`F12` 全局急停）；若遇管理员权限窗口被 UIPI 拒绝，可提示运行项目内 `npm run daemon:admin` 提权守护。",
    CUAFAST_CONFIG.ruleMarkers.end,
  ].join("\n");
}
