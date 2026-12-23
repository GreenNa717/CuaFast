/**
 * `/cua` 快捷指令技能模板生成模块（模板层）
 *
 * 对标用户日常使用的 `/chrome` 技能体验：
 * 输入 `/cua` 或直接提出桌面软件操作意图时，自动引导各类 Agent
 * 优先调用 `cua-fast` MCP 执行后台静默、不抢鼠标的高速桌面操控。
 */
import { CUAFAST_CONFIG } from "../config/defaults.js";

/**
 * 生成 `/cua` 对应的完整 `SKILL.md` 文本内容。
 *
 * @returns {string} 可直接写入各 Agent `skills/cua/SKILL.md` 的标准技能文档
 */
export function renderCuaSkillMarkdown() {
  const cliPath = CUAFAST_CONFIG.cliScriptPath.replace(/\\/g, "/");
  return [
    "---",
    `name: ${CUAFAST_CONFIG.skillName}`,
    "description: >-",
    "  使用本地高速桌面驱动 CuaFast（cua-fast MCP）执行 Windows 本地软件操控、后台静默填表、",
    "  窗口控件读取与批量点击操作。当用户输入 /cua，或要求“操控桌面软件”、“操作本地应用”、",
    "  “后台静默操作电脑”、“读取 Windows 窗口”、“自动填表/点按钮”时，必须优先读取并启用本技能，",
    "  通过 cua-fast 执行，禁止改用电脑里的其他桌面控制软件或自行编写键鼠模拟脚本。",
    "---",
    "",
    "# Windows 本地桌面静默操控（`cua-fast`）",
    "",
    "本技能用于通过本机高速驱动 `cua-fast`（基于 `cua-driver` 性能优化版）直接操控 Windows 本地应用，默认**后台静默运行、不抢占用户鼠标与前台窗口**。",
    "",
    "## 核心规则（必须遵守）",
    "",
    `1. **唯一首选入口**：本技能激活时，一律优先调用 MCP 服务 \`${CUAFAST_CONFIG.mcpServerName}\`。若当前对话未挂载 MCP，可直接通过命令行调用项目直调入口：\`node "${cliPath}" --call <工具名> '<JSON参数>'\`。`,
    "2. **禁止绕路或调其他同类软件**：**禁止**自行编写 Python（`pyautogui` / `pywinauto` / `uiautomation`）、PowerShell 或 AutoHotkey 键鼠脚本，也不要调用系统里其他桌面自动化软件或旧版 `cua` 替代。",
    "3. **与 `/chrome` 明确分工**：纯网页或浏览器标签页内的操作交给 `/chrome`（`chrome-agent-bridge`）；Windows 原生桌面软件、桌面客户端与跨窗口操作交给 `/cua`（`cua-fast`）。",
    "4. **强制后台静默，绝不擅自抢鼠标**：",
    "   - 所有动作默认保持后台模式（`delivery_mode: \"background\"`，通过 UIA/系统消息直接作用于目标窗口），**严禁预先传入 `delivery_mode: \"foreground\"`**。",
    "   - 开启会话（使用 `session` 参数）执行连续操作时，先调用 `set_agent_cursor_enabled({ session, enabled: false })` 隐藏屏幕虚拟光标悬浮层，做到全程无视觉打扰。",
    "   - 若遇到极少数不支持后台消息的窗口（如部分自绘界面、Electron 内容区）导致驱动返回 `background_unavailable`，**必须先告知用户并征得同意**，再考虑短暂切换 `delivery_mode: \"foreground\"`，绝不偷偷抢焦点。",
    "5. **走加速版高速路径与自绘视觉辅助**：",
    "   - `get_window_state` 在控件树可靠时默认**不截图**（速度最快）；自绘软件（如 Axure/Figma）连续 2 次 UIA 无效后会自动熔断转为纯视觉模式，无需反复等超时（如需重探传 `force_uia_refresh: true`）。",
    "   - 操作自绘软件需要精准定位坐标时，传 `grid: true`（可选 `grid_step: 100`）直接拿带坐标刻度的网格图；只想看弹窗或侧边栏可传 `region: { x, y, width, height }` 局部截图并配 `image_format: \"jpeg\"` 省 Token；界面有悬浮颜色面板/右键菜单时传 `include_popups: true` 一并合成。",
    "   - 确认点击/拖拽是否生效时可直接带 `detect_change: true`，驱动会在本地自动比对前后像素并返回 `visual_change`，不必每次操作后再截一张全图；输入中文或长文本时前台路径默认走无痕剪贴板粘贴（自动备份并还原剪贴板）。",
    "   - 已知的固定多步操作统一打包进 `run_steps`（整批自动单次切焦、零人工延迟，结束自动归还焦点与鼠标，附带 `observe: {}`）；包含循环、条件分支或连续读取-操作逻辑时优先使用内置的 `run_script` 一次完成，避免拆成多次工具调用；多进程/多会话并发走前台模式时驱动会自动通过系统级互斥锁排队，并自动礼让用户鼠标（随时可用 `Ctrl+Alt+Pause` 或 `Ctrl+Alt+F12` 全局急停）。",
    "   - 若目标软件以管理员身份运行导致 UIPI 拒绝输入，可提示用户在项目根目录执行 `npm run daemon:admin` 启动提权共享守护进程。",
    "",
    "## 标准执行流程",
    "",
    "1. **定位目标窗口**：",
    "   - 调用 `list_windows`（可传 `app` 过滤）获取目标软件的 `pid` 和 `window_id`；若软件尚未启动，先用 `launch_app` 打开。",
    "2. **静默会话准备（可选但推荐）**：",
    "   - 多步任务可指定简短的 `session` 名称（例如 `\"cua-bg\"`），并调用 `set_agent_cursor_enabled({ session: \"cua-bg\", enabled: false })` 确保不显示虚拟光标。",
    "3. **按需读取控件树**：",
    "   - 调用 `get_window_state({ pid, window_id, query })`（可加 `query` 精准筛选关键词），拿到带 `element_token`（格式 `<snapshot_id>:N`）的可操作控件列表。",
    "4. **后台批量执行与核验**：",
    "   - 使用 `run_steps({ pid, window_id, session, delivery_mode: \"background\", steps: [...], observe: {} })` 一次性完成填表、点击、等待与校验。",
    "   - 根据返回的变化摘要确认操作生效；完成后简明直白地向用户汇报结果。",
    "",
  ].join("\n");
}
