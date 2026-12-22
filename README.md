# CuaFast

Windows x64 原生桌面操控驱动（独立项目，已从 `ChromeAgentBridge` 拆分出来），基于 `trycua/cua` 的 `cua-driver 0.73.0` 加上了批处理与按需截图性能补丁。

## 目录说明

- `dist/cua-fast/cua-driver.exe`：编译好的加速版驱动，直接以 stdio 方式运行。
- `dist/cua-fast/mcp.json` / `codex.toml`：可直接复制给 MCP 客户端的启动配置。
- `dist/cua-work/`：编译工作目录、Cargo 缓存与原版基线 `baseline.exe`（可按需清理）。
- `cua-fast/`：性能补丁 `driver.patch`、构建脚本 `build.mjs` 与双版本对比测速 `benchmark.mjs`。
- `cua/`：独立克隆的上游 `trycua/cua` 源码仓库（锁定提交 `3ba6c9dff63e38084324306f23fd27513381f1be`）。
- `src/`：模块化一键接入与配置代码（含配置层、`/cua` 技能与路由规则模板、文件与驱动服务、多 Agent 适配器与 CLI 入口）。
- `bin/cua-cli.js`：命令行直调入口，输出 JSON。

## 常用命令

```powershell
# 安装依赖（仅用于命令行与对比测速）
npm install

# 一键接入本机所有已安装的 Agent（写入 MCP、全局路由规则、/cua 技能，并开启后台静默设置）
npm run setup
npm run setup:status
npm run setup:uninstall

# 检查驱动与 MCP 握手
npm run check

# 列出工具或调用单个工具
npm run tools
npm run call -- get_screen_size
'{"topic":"overview"}' | node bin/cua-cli.js --call get_guide -

# 重新构建加速版（加 -- --baseline --test 可同时构建原版并跑测试）
npm run build

# 对比原版与加速版测速（12 个输入框离屏 WinForms 窗口）
npm run bench
```

## 接入 MCP 客户端

直接使用 `dist/cua-fast/mcp.json` 或 `dist/cua-fast/codex.toml` 中的配置（命令为 `dist/cua-fast/cua-driver.exe` 的绝对路径，参数为 `["mcp", "--direct", "--cursor-reduced-motion", "on"]`）。

### 常用开关与新增能力
- **工具按需分层**：默认暴露 `core`（17 个核心桌面操控工具，Schema 体积减少 53.7%）。需要录屏、浏览器、光标或全部工具时，可通过启动参数 `--profile core,recording` / `--profile full` 或环境变量 `CUA_DRIVER_TOOL_PROFILE=full` 切换（直接按工具名调用仍保持向后兼容）。
- **网格坐标与弹窗截图**：`get_window_state` 支持 `grid: true`（`grid_step` 25–500，默认 100）、`include_popups: true`、`force_uia_refresh: true`。
- **录屏精准裁剪**：`start_recording` 新增 `video_target`（`"primary"` 默认仅主屏 | `"window"` 按目标窗口 | `"display"` 指定显示器 | `"desktop"` 全虚拟桌面），并自动复用相邻帧与后台异步落盘。
- **多会话前台排队锁**：并发前台调用或整段 `run_steps` 自动按 FIFO 事务排队，支持 `foreground_lock_timeout_ms` 或环境变量 `CUA_DRIVER_FG_LOCK_TIMEOUT_MS`。
