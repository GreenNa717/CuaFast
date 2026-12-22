/**
 * 多 Agent 适配器注册表模块（扩展核心层）
 *
 * 采用声明式适配器清单设计：
 * - 每个 Agent 只需定义检测路径、MCP 接入方式、规则写入方式与 Skill 安装目录；
 * - 未来新增任何新 Agent（如 Windsurf、Cline、Roo Code 等），只需在 `createAgentAdapters`
 *   里追加一项配置对象，无需修改主流程代码。
 */
import fs from "node:fs";
import path from "node:path";
import {
  buildCodexTomlBlock,
  buildJsonMcpServerEntry,
  CUAFAST_CONFIG,
  getUserHomeDir,
} from "../config/defaults.js";
import {
  removeJsonMcpServer,
  removeMarkedBlock,
  removeStandaloneFile,
  syncStandaloneFile,
  upsertCodexTomlMcpServer,
  upsertJsonMcpServer,
  upsertMarkedBlock,
} from "../services/file-store.js";
import { renderCuaSkillMarkdown } from "../templates/cua-skill.js";
import { renderRoutingRuleBlock } from "../templates/routing-rule.js";

/**
 * 判断某个路径是否存在（文件或目录均可）。
 *
 * @param {string} targetPath 待检测路径
 * @returns {boolean} 存在返回 true
 */
function exists(targetPath) {
  return fs.existsSync(targetPath);
}

/**
 * 构建单个通用适配器对象，将“声明式描述”统一封装为标准的
 * `detect / status / install / uninstall` 四方法接口。
 *
 * @param {object} spec 适配器声明对象
 * @param {string} spec.id 唯一标识
 * @param {string} spec.name 展示名称
 * @param {string[]} spec.detectPaths 命中任意路径即视为本机安装了该 Agent
 * @param {{ type: "json" | "codex-toml", path: string } | null} spec.mcp MCP 配置文件定义
 * @param {{ type: "standalone" | "marked-block", path: string } | null} spec.rule 全局规则文件定义
 * @param {string | null} spec.skillPath `/cua` 技能文件 `SKILL.md` 目标路径
 * @returns {object} 标准化 Agent 适配器实例
 */
function defineAgentAdapter(spec) {
  return {
    id: spec.id,
    name: spec.name,
    spec,

    /**
     * 检测本机是否已安装或初始化该 Agent。
     *
     * @returns {boolean} 已检测到返回 true
     */
    detect() {
      return spec.detectPaths.some((p) => exists(p));
    },

    /**
     * 读取当前 Agent 对 CuaFast 的接入状态（MCP、规则、`/cua` 技能）。
     *
     * @returns {{ id: string, name: string, detected: boolean, mcp: boolean | null, rule: boolean | null, skill: boolean | null }} 状态对象
     */
    status() {
      const detected = this.detect();
      let mcp = null;
      if (spec.mcp) {
        if (!exists(spec.mcp.path)) {
          mcp = false;
        } else {
          const text = fs.readFileSync(spec.mcp.path, "utf8");
          mcp = spec.mcp.type === "json"
            ? text.includes(`"${CUAFAST_CONFIG.mcpServerName}"`)
            : text.includes(`[mcp_servers.${CUAFAST_CONFIG.mcpServerName}]`);
        }
      }

      let rule = null;
      if (spec.rule) {
        if (!exists(spec.rule.path)) {
          rule = false;
        } else {
          const text = fs.readFileSync(spec.rule.path, "utf8");
          rule = text.includes(CUAFAST_CONFIG.ruleMarkers.start);
        }
      }

      const skill = spec.skillPath ? exists(spec.skillPath) : null;
      return { id: spec.id, name: spec.name, detected, mcp, rule, skill };
    },

    /**
     * 一键安装或幂等更新当前 Agent 的 MCP、全局路由规则与 `/cua` 技能。
     *
     * @returns {{ id: string, name: string, actions: string[], backups: string[] }} 执行明细
     */
    install() {
      const actions = [];
      const backups = [];

      if (spec.mcp) {
        const res = spec.mcp.type === "json"
          ? upsertJsonMcpServer(
              spec.mcp.path,
              CUAFAST_CONFIG.mcpServerName,
              buildJsonMcpServerEntry(),
              spec.id,
            )
          : upsertCodexTomlMcpServer(
              spec.mcp.path,
              CUAFAST_CONFIG.mcpServerName,
              buildCodexTomlBlock(),
              spec.id,
            );
        actions.push(res.changed ? "MCP已写入" : "MCP已是最新");
        if (res.backupPath) backups.push(res.backupPath);
      }

      if (spec.rule) {
        const ruleText = renderRoutingRuleBlock();
        const res = spec.rule.type === "standalone"
          ? syncStandaloneFile(spec.rule.path, ruleText)
          : upsertMarkedBlock(
              spec.rule.path,
              CUAFAST_CONFIG.ruleMarkers.start,
              CUAFAST_CONFIG.ruleMarkers.end,
              ruleText,
              spec.id,
            );
        actions.push(res.changed ? "路由规则已写入" : "路由规则已是最新");
        if (res.backupPath) backups.push(res.backupPath);
      }

      if (spec.skillPath) {
        const res = syncStandaloneFile(spec.skillPath, renderCuaSkillMarkdown());
        actions.push(res.changed ? "/cua技能已写入" : "/cua技能已是最新");
      }

      return { id: spec.id, name: spec.name, actions, backups };
    },

    /**
     * 一键无损卸载当前 Agent 中写入的 CuaFast 配置，保留用户其他原有设置。
     *
     * @returns {{ id: string, name: string, actions: string[] }} 卸载明细
     */
    uninstall() {
      const actions = [];

      if (spec.mcp) {
        const res = spec.mcp.type === "json"
          ? removeJsonMcpServer(spec.mcp.path, CUAFAST_CONFIG.mcpServerName, `${spec.id}-uninstall`)
          : removeMarkedBlock(
              spec.mcp.path,
              CUAFAST_CONFIG.tomlMarkers.start,
              CUAFAST_CONFIG.tomlMarkers.end,
              `${spec.id}-uninstall`,
            );
        if (res.changed) actions.push("MCP已移除");
      }

      if (spec.rule) {
        const res = spec.rule.type === "standalone"
          ? removeStandaloneFile(spec.rule.path)
          : removeMarkedBlock(
              spec.rule.path,
              CUAFAST_CONFIG.ruleMarkers.start,
              CUAFAST_CONFIG.ruleMarkers.end,
              `${spec.id}-uninstall`,
            );
        if (res.changed) actions.push("路由规则已移除");
      }

      if (spec.skillPath) {
        const res = removeStandaloneFile(spec.skillPath, true);
        if (res.changed) actions.push("/cua技能已移除");
      }

      return { id: spec.id, name: spec.name, actions };
    },
  };
}

/**
 * 创建并返回当前支持的所有 Agent 适配器列表。
 *
 * @param {string} [homeDir=getUserHomeDir()] 用户主目录路径
 * @returns {Array<ReturnType<typeof defineAgentAdapter>>} 适配器实例数组
 */
export function createAgentAdapters(homeDir = getUserHomeDir()) {
  const skillFile = path.join(CUAFAST_CONFIG.skillName, "SKILL.md");

  return [
    defineAgentAdapter({
      id: "antigravity",
      name: "Antigravity (Gemini)",
      detectPaths: [path.join(homeDir, ".gemini", "config")],
      mcp: { type: "json", path: path.join(homeDir, ".gemini", "config", "mcp_config.json") },
      rule: {
        type: "standalone",
        path: path.join(homeDir, ".gemini", "config", "rules", "cua-fast-routing.md"),
      },
      skillPath: path.join(homeDir, ".gemini", "config", "skills", skillFile),
    }),
    defineAgentAdapter({
      id: "claude-code",
      name: "Claude Code",
      detectPaths: [path.join(homeDir, ".claude"), path.join(homeDir, ".claude.json")],
      mcp: { type: "json", path: path.join(homeDir, ".claude.json") },
      rule: { type: "marked-block", path: path.join(homeDir, ".claude", "CLAUDE.md") },
      skillPath: path.join(homeDir, ".claude", "skills", skillFile),
    }),
    defineAgentAdapter({
      id: "codex",
      name: "Codex",
      detectPaths: [path.join(homeDir, ".codex")],
      mcp: { type: "codex-toml", path: path.join(homeDir, ".codex", "config.toml") },
      rule: { type: "marked-block", path: path.join(homeDir, ".codex", "AGENTS.md") },
      skillPath: path.join(homeDir, ".codex", "skills", skillFile),
    }),
    defineAgentAdapter({
      id: "cursor",
      name: "Cursor",
      detectPaths: [path.join(homeDir, ".cursor")],
      mcp: { type: "json", path: path.join(homeDir, ".cursor", "mcp.json") },
      rule: null,
      skillPath: path.join(homeDir, ".cursor", "skills", skillFile),
    }),
    defineAgentAdapter({
      id: "shared-agents",
      name: "通用 Agents Skills (~/.agents)",
      detectPaths: [path.join(homeDir, ".agents", "skills")],
      mcp: null,
      rule: null,
      skillPath: path.join(homeDir, ".agents", "skills", skillFile),
    }),
  ];
}
