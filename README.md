# CuaFast

Windows x64 原生高速桌面操控驱动（独立项目），基于 `trycua/cua`（锁定 `cua-driver 0.73.0`，提交 `3ba6c9dff63e38084324306f23fd27513381f1be`），通过无侵入性能与体验补丁实现**高速批处理、后台静默不抢鼠标、自绘软件视觉定位、精准裁剪录屏与多 Agent 一键 `/cua` 接入**。

---

## 核心特性

1. **纯引擎级高速执行（零软件特化）**
   - 原生 UIA 控件树可靠时默认**按需跳过截图**，读窗体积从 `24+ KB` 降至 `~3.4 KB`。
   - `run_steps` 批处理支持**整批单次切焦 + 结束单次还原**：取消每步来回切焦、每步光标回弹与每步 3 秒焦点轮询；同进程可见悬浮弹窗（取色器、菜单、下拉层）自动保留焦点不误关。
   - 默认开启**极速输入节拍**（`CUA_DRIVER_FAST_INPUT=1`）：单步点击后人工停顿从 `120 ms` 降至 `15 ms`，默认拖拽从 `500 ms / 20 步` 缩至 `80 ms / 6 步`（显式传参仍严格按调用方执行），10 步前台点+拖+输入批处理实测从 `1.80 s` 降至 `0.95 s`。
   - 将内嵌沙箱脚本引擎 `run_script` 纳入默认 `core` 工具集，AI 可在单次调用内完成循环、条件分支与多步操作（5 连点+读窗实测仅 `206 ms`），彻底消除多余的大模型往返轮次。
   - `get_window_state` 支持 `image_format: "jpeg"` 与 `image_quality`（1–95，默认 80），全尺寸桌面窗口截图体积实测减少 **64.5%**（`585.5 KB → 208.0 KB`）。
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
   - MCP 工具列表默认采用 `core` 分层（18 个核心工具，含 `run_steps` 与 `run_script`），Schema 体积减少 **51.5%**，可通过 `--profile` 或 `CUA_DRIVER_TOOL_PROFILE` 按需开启扩展工具。
6. **跨 Agent 一键接入与 `/cua` 快捷指令**
   - 内置模块化适配器，一键向 **Antigravity、Claude Code、Codex、Cursor** 及 `~/.agents/skills` 同步 MCP 配置、全局路由规则、`/cua` 技能与驱动后台静默设置。

---

## 实测对比数据

| 测试项目 | 原版 / 改造前 | CuaFast 优化后 | 提升幅度 |
| --- | --- | --- | --- |
| 单次读窗口（12 格 WinForms） | 96.44 ms / 24.4 KB | **54.53 ms / 3.4 KB** | 耗时 -43%，体积 -86% |
| 按名称批量填 12 项 | 10.21 s | **1.18 s** | **8.67×** |
| 稳定表单令牌批量填 12 项 | 8.47 s | **0.40 s** | **21.17×** |
| 10 步前台混合批处理（点+拖+输） | 1.80 s（旧节拍） | **0.95 s**（极速引擎） | 耗时接近减半 |
| `run_script` 单次调用 5 连点+读窗 | 6 次工具往返 | **206 ms**（1 次调用） | 零模型往返延迟 |
| 全尺寸窗口视觉截图体积（1920×1032） | 585.5 KB（PNG） | **208.0 KB**（JPEG q=80） | **体积 -64.5%** |
| 自绘窗口熔断后读窗 | 每步卡 UIA 遍历/超时 | **14.45 ms**（直出截图） | 跳过无效 UIA 等待 |
| 默认 MCP 工具 Schema 体积 | 63 工具 / 213.0 KB | **18 工具 / 103.3 KB** | **体积 -51.5%** |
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
| 工具分层 | `--profile <spec>` 或 `CUA_DRIVER_TOOL_PROFILE` | 默认 `core`（18 工具，含 `run_script`）；可选 `recording`、`advanced`、`cursor`、`browser`、`admin`、`full` 或逗号组合（如 `core,recording`），直接按名调用仍兼容 |
| 极速输入节拍 | `CUA_DRIVER_FAST_INPUT` | 默认开启（`1`）：点击停顿 `15 ms`、拖拽默认 `80 ms / 6 步`；设为 `0` 恢复上游 `120 ms` / `500 ms / 20 步` 节拍 |
| 轻量 JPEG 截图 | `get_window_state({ image_format: "jpeg", image_quality: 80 })` | 可选 `"png"` / `"jpeg"`（`image_quality` 1–95）；也可用 `CUA_DRIVER_DEFAULT_IMAGE_FORMAT=jpeg` 全局默认开启 |
| 坐标网格截图 | `get_window_state({ grid: true, grid_step: 100 })` | `grid_step` 范围 `25..=500`，坐标与 `click`/`drag` 严格 1:1 对齐 |
| 悬浮弹窗合成 | `get_window_state({ include_popups: true })` | 将同进程可见悬浮弹窗/菜单合成到主窗口截图中并返回 `popups` 元数据 |
| 强制重探 UIA | `get_window_state({ force_uia_refresh: true })` | 重置该窗口的 UIA 熔断器并强制重新遍历 |
| 精准录屏裁剪 | `start_recording({ record_video: true, video_target })` | `"primary"`（默认主屏）、`"window"`（配 `pid`/`window_id`）、`"display"`（配 `display_index`）、`"desktop"` |
| 前台排队锁超时 | `foreground_lock_timeout_ms` 或 `CUA_DRIVER_FG_LOCK_TIMEOUT_MS` | 默认 `15000` ms（范围 `200..=60000`） |
| 兼容旧字段 | `CUA_DRIVER_INCLUDE_LEGACY_WINDOWS=1` | 重新在 `list_windows` 中输出 `_legacy_windows` |
| 配置目录隔离 | `CUA_DRIVER_RS_HOME` / `CUA_HOME` | 隔离 `config.json` 与运行状态，不读写用户主目录 |
