# CuaFast

Windows x64 原生高速桌面操控驱动（独立项目），基于 `trycua/cua`（锁定 `cua-driver 0.73.0`，提交 `3ba6c9dff63e38084324306f23fd27513381f1be`），通过无侵入性能与体验补丁实现**高速批处理、后台静默不抢鼠标、自绘软件视觉定位、精准裁剪录屏与多 Agent 一键 `/cua` 接入**。

---

## 核心特性

1. **高速控件树与批处理加速**
   - 原生 UIA 控件树可靠时默认**按需跳过截图**，读窗体积从 `24+ KB` 降至 `~3.4 KB`。
   - `run_steps` 批处理中间步骤解除虚拟光标动画阻塞，并复用同一步 `wait_for` 的定位结果，配合 16ms → 32ms → 64ms 自适应快轮询大幅提速。
2. **后台静默与多光标前台排队锁**
   - 默认采用 `delivery_mode: "background"`（UIA / PostMessage），不切前台、不抢物理鼠标，支持多窗口真并行。
   - 必须走 `foreground`（`SendInput`）的单步或整段 `run_steps` 自动通过 FIFO 事务租约锁排队，支持同事务重入与超时拒绝（`foreground_lock_timeout`），防止多 Agent 并发抢焦点、串字或乱拖拽。
3. **自绘软件 UIA 自动熔断 + 内置坐标网格**
   - 针对 Axure RP、Figma、游戏画布等自绘窗口，连续 2 次 UIA 超时或空控件树自动熔断，后续读窗和录屏跳过 1 秒无效等待直接走纯视觉模式（传 `force_uia_refresh: true` 可重置重探）。
   - `get_window_state` 支持 `grid: true`（`grid_step` 25–500，默认 100），在缩放后的最终画面上叠加与 `click`/`drag` 1:1 对齐的像素坐标网格与标尺。
   - 支持 `include_popups: true`，自动将同进程可见悬浮弹窗（颜色选择器、右键菜单、下拉面板）合成到主窗口截图中。
4. **精准裁剪录屏 + 帧复用 + 异步落盘**
   - `start_recording` 默认 `video_target: "primary"` 严格只录主显示器（避免双屏拼接浪费体积），并支持 `"window"`（按目标窗口裁剪）、`"display"`（按显示器索引）与 `"desktop"`（全虚拟桌面）。
   - 连续同窗口步骤自动复用上一步 `after.png` 作为下一步 `before.png`，每步截图与 JSON 由后台线程顺序异步落盘（停录前自动刷盘）。
5. **Windows 基础体验修复与工具按需分层**
   - `get_screen_size` 完整上报主屏、虚拟桌面及全部显示器坐标与缩放比；`list_windows` 过滤 `1×1` 隐藏幽灵窗与 DWM 隐身窗，清理冗余 `_legacy_windows` 与 macOS 文案；修正静态/只读控件误标 `set_value`；修复 `CUA_DRIVER_RS_HOME` / `CUA_HOME` 对 `config.json` 的彻底隔离。
   - MCP 工具列表默认采用 `core` 分层（17 个核心工具），Schema 体积减少 **53.7%**，可通过 `--profile` 或 `CUA_DRIVER_TOOL_PROFILE` 按需开启扩展工具。
6. **跨 Agent 一键接入与 `/cua` 快捷指令**
   - 内置模块化适配器，一键向 **Antigravity、Claude Code、Codex、Cursor** 及 `~/.agents/skills` 同步 MCP 配置、全局路由规则、`/cua` 技能与驱动后台静默设置。

---

## 实测对比数据

| 测试项目 | 原版 / 改造前 | CuaFast 优化后 | 提升幅度 |
| --- | --- | --- | --- |
| 单次读窗口（12 格 WinForms） | 117.38 ms / 24.4 KB | **49.78 ms / 3.4 KB** | 耗时 -58%，体积 -86% |
| 按名称批量填 12 项 | 10.19 s | **1.19 s** | **8.58×** |
| 稳定表单令牌批量填 12 项 | 8.44 s | **0.38 s** | **22.44×** |
| 自绘窗口熔断后读窗 | 每步卡 UIA 遍历/超时 | **14.45 ms**（直出截图） | 跳过无效 UIA 等待 |
| 默认 MCP 工具 Schema 体积 | 63 工具 / 213.0 KB | **17 工具 / 98.6 KB** | **体积 -53.7%** |
| 双屏环境下主屏录屏分辨率 | 4480×1600（全桌面） | **1920×1080**（或目标窗口尺寸） | 精准裁剪，体积骤降 |

---

## 目录说明

- `dist/cua-fast/cua-driver.exe`：编译好的加速版 Windows x64 驱动（stdio MCP / daemon 服务）。
- `dist/cua-fast/mcp.json` / `codex.toml`：可直接复用的 MCP 客户端配置模板。
- `cua-fast/`：核心性能与架构补丁 `driver.patch`、隔离构建脚本 `build.mjs`、双版本测速 `benchmark.mjs` 与测试窗体 `Fixture.cs`。
- `src/`：模块化一键接入代码（`config/`、`templates/`、`services/`、`adapters/`、`cli/` 分层解耦）。
- `bin/cua-cli.js`：命令行直调 MCP 入口，输出 JSON。
- `cua/`：锁定提交的上游 `trycua/cua` 只读参考仓库（补丁仅作用于隔离副本，不污染上游源码）。
- `AGENTS.md`：本项目长期开发与提交流程规范。

---

## 常用命令

```powershell
# 安装 Node 依赖（用于 CLI、一键接入与对比测速）
npm install

# 一键接入本机所有已安装的 Agent（写入 MCP、路由规则、/cua 技能并开启驱动静默设置）
npm run setup
npm run setup:status
npm run setup:uninstall

# 检查驱动握手与工具列表
npm run check
npm run tools
npm run call -- get_screen_size
'{"topic":"overview"}' | node bin/cua-cli.js --call get_guide -

# 从锁定上游副本打补丁重新编译（编译前自动关闭占用中的旧驱动进程）
npm run build
npm run build -- --test             # 附带运行全部核心 Rust 单元测试
npm run build -- --baseline --test  # 同时构建原版基线用于对比测速

# 原版 vs 加速版实测对比（12 格离屏 WinForms 窗口）
npm run bench
```

---

## 参数与环境变量开关

| 能力 | 参数 / 环境变量 | 说明 |
| --- | --- | --- |
| 工具分层 | `--profile <spec>` 或 `CUA_DRIVER_TOOL_PROFILE` | 默认 `core`（17 工具）；可选 `recording`、`advanced`、`cursor`、`browser`、`admin`、`full` 或逗号组合（如 `core,recording`），直接按名调用仍兼容 |
| 坐标网格截图 | `get_window_state({ grid: true, grid_step: 100 })` | `grid_step` 范围 `25..=500`，坐标与 `click`/`drag` 严格 1:1 对齐 |
| 悬浮弹窗合成 | `get_window_state({ include_popups: true })` | 将同进程可见悬浮弹窗/菜单合成到主窗口截图中并返回 `popups` 元数据 |
| 强制重探 UIA | `get_window_state({ force_uia_refresh: true })` | 重置该窗口的 UIA 熔断器并强制重新遍历 |
| 精准录屏裁剪 | `start_recording({ record_video: true, video_target })` | `"primary"`（默认主屏）、`"window"`（配 `pid`/`window_id`）、`"display"`（配 `display_index`）、`"desktop"` |
| 前台排队锁超时 | `foreground_lock_timeout_ms` 或 `CUA_DRIVER_FG_LOCK_TIMEOUT_MS` | 默认 `15000` ms（范围 `200..=60000`） |
| 兼容旧字段 | `CUA_DRIVER_INCLUDE_LEGACY_WINDOWS=1` | 重新在 `list_windows` 中输出 `_legacy_windows` |
| 配置目录隔离 | `CUA_DRIVER_RS_HOME` / `CUA_HOME` | 隔离 `config.json` 与运行状态，不读写用户主目录 |
