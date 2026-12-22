/**
 * 文件读写、备份与配置合并基础服务模块（服务层）
 *
 * 封装幂等写入 JSON、TOML、Markdown 标记块与时间戳备份能力，
 * 确保修改各类外部 Agent 配置文件时安全、原子、不丢失原有配置。
 */
import fs from "node:fs";
import path from "node:path";
import { CUAFAST_CONFIG } from "../config/defaults.js";

/**
 * 生成易读的本地时间戳字符串（格式：YYYYMMDD-HHmmss），用于备份文件命名。
 *
 * @returns {string} 时间戳标识
 */
export function formatBackupTimestamp() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return [
    now.getFullYear(),
    pad(now.getMonth() + 1),
    pad(now.getDate()),
    "-",
    pad(now.getHours()),
    pad(now.getMinutes()),
    pad(now.getSeconds()),
  ].join("");
}

/**
 * 在修改目标文件前创建一份安全备份到项目本地备份目录中。
 * 这样不会在用户的 `~/.codex` 或 `~/.claude` 目录里制造杂乱的 `.bak` 垃圾文件。
 *
 * @param {string} targetPath 即将修改的目标文件路径
 * @param {string} label 备份标签（如 agent ID）
 * @returns {string | null} 备份文件路径；若原文件不存在则返回 null
 */
export function backupFileBeforeWrite(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    return null;
  }
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, "_");
  const backupDir = path.join(CUAFAST_CONFIG.backupRootDir, safeLabel);
  fs.mkdirSync(backupDir, { recursive: true });
  const baseName = path.basename(targetPath);
  const backupPath = path.join(backupDir, `${baseName}.${formatBackupTimestamp()}.bak`);
  fs.copyFileSync(targetPath, backupPath);
  return backupPath;
}

/**
 * 使用临时文件 + 重命名方式安全写入文本文件，避免写入中断导致配置损坏。
 *
 * @param {string} filePath 目标文件路径
 * @param {string} content 要写入的 UTF-8 文本内容
 * @returns {void}
 */
export function writeTextAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, content, "utf8");
  try {
    fs.renameSync(tempPath, filePath);
  } catch {
    // 跨卷或目标被占用时退回直接覆写，并清理临时文件
    fs.copyFileSync(tempPath, filePath);
    fs.rmSync(tempPath, { force: true });
  }
}

/**
 * 在 JSON 配置文件的 `mcpServers` 对象中幂等写入或更新指定 MCP 服务条目。
 *
 * @param {string} filePath JSON 配置文件路径
 * @param {string} serverName MCP 服务名称
 * @param {object} serverConfig MCP 服务配置对象
 * @param {string} backupLabel 备份标签
 * @returns {{ changed: boolean, backupPath: string | null }} 执行结果与备份路径
 */
export function upsertJsonMcpServer(filePath, serverName, serverConfig, backupLabel) {
  let root = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").trim();
    root = raw ? JSON.parse(raw) : {};
  }
  if (!root.mcpServers || typeof root.mcpServers !== "object" || Array.isArray(root.mcpServers)) {
    root.mcpServers = {};
  }

  const nextSerialized = JSON.stringify(serverConfig);
  const prevSerialized = JSON.stringify(root.mcpServers[serverName]);
  if (prevSerialized === nextSerialized) {
    return { changed: false, backupPath: null };
  }

  const backupPath = backupFileBeforeWrite(filePath, backupLabel);
  root.mcpServers[serverName] = serverConfig;
  writeTextAtomic(filePath, JSON.stringify(root, null, 2) + "\n");
  return { changed: true, backupPath };
}

/**
 * 从 JSON 配置文件的 `mcpServers` 中移除指定 MCP 服务条目。
 *
 * @param {string} filePath JSON 配置文件路径
 * @param {string} serverName MCP 服务名称
 * @param {string} backupLabel 备份标签
 * @returns {{ changed: boolean, backupPath: string | null }} 执行结果
 */
export function removeJsonMcpServer(filePath, serverName, backupLabel) {
  if (!fs.existsSync(filePath)) {
    return { changed: false, backupPath: null };
  }
  const raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "").trim();
  const root = raw ? JSON.parse(raw) : {};
  if (!root.mcpServers || !(serverName in root.mcpServers)) {
    return { changed: false, backupPath: null };
  }
  const backupPath = backupFileBeforeWrite(filePath, backupLabel);
  delete root.mcpServers[serverName];
  writeTextAtomic(filePath, JSON.stringify(root, null, 2) + "\n");
  return { changed: true, backupPath };
}

/**
 * 转义正则表达式特殊字符，确保标记匹配精准无误。
 *
 * @param {string} text 原始标记字符串
 * @returns {string} 转义后的正则片段
 */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * 在单文件文本（如 Markdown 规则文件或 TOML 文件）中按起止标记幂等写入/更新区块。
 *
 * @param {string} filePath 目标文件路径
 * @param {string} startMarker 区块起始标记
 * @param {string} endMarker 区块结束标记
 * @param {string} blockContent 包含起止标记的完整区块文本
 * @param {string} backupLabel 备份标签
 * @returns {{ changed: boolean, backupPath: string | null }} 执行结果
 */
export function upsertMarkedBlock(filePath, startMarker, endMarker, blockContent, backupLabel) {
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "")
    : "";
  const pattern = new RegExp(
    `${escapeRegExp(startMarker)}[\\s\\S]*?${escapeRegExp(endMarker)}`,
    "m",
  );

  let next;
  if (pattern.test(existing)) {
    next = existing.replace(pattern, blockContent);
  } else {
    const trimmed = existing.trimEnd();
    next = trimmed ? `${trimmed}\n\n${blockContent}\n` : `${blockContent}\n`;
  }

  if (next === existing) {
    return { changed: false, backupPath: null };
  }
  const backupPath = backupFileBeforeWrite(filePath, backupLabel);
  writeTextAtomic(filePath, next);
  return { changed: true, backupPath };
}

/**
 * 从单文件文本中移除指定起止标记包裹的区块。
 *
 * @param {string} filePath 目标文件路径
 * @param {string} startMarker 区块起始标记
 * @param {string} endMarker 区块结束标记
 * @param {string} backupLabel 备份标签
 * @returns {{ changed: boolean, backupPath: string | null }} 执行结果
 */
export function removeMarkedBlock(filePath, startMarker, endMarker, backupLabel) {
  if (!fs.existsSync(filePath)) {
    return { changed: false, backupPath: null };
  }
  const existing = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  const pattern = new RegExp(
    `\\r?\\n*${escapeRegExp(startMarker)}[\\s\\S]*?${escapeRegExp(endMarker)}\\r?\\n*`,
    "m",
  );
  if (!pattern.test(existing)) {
    return { changed: false, backupPath: null };
  }
  const backupPath = backupFileBeforeWrite(filePath, backupLabel);
  const cleaned = existing.replace(pattern, "\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  writeTextAtomic(filePath, cleaned ? `${cleaned}\n` : "");
  return { changed: true, backupPath };
}

/**
 * 清理 TOML 文件中未带标记的同名 `[mcp_servers.<name>]`（及其子表）残留，
 * 避免与新写入的标记区块产生重复键冲突。
 *
 * @param {string} content 原始 TOML 文本
 * @param {string} serverName MCP 服务名
 * @returns {string} 清理后的 TOML 文本
 */
function stripUnmarkedTomlServer(content, serverName) {
  const lines = content.split(/\r?\n/);
  const headerPattern = new RegExp(`^\\[mcp_servers\\.${escapeRegExp(serverName)}(?:\\.|\\])`);
  const kept = [];
  let skipping = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      skipping = headerPattern.test(trimmed);
    }
    if (!skipping) {
      kept.push(line);
    }
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
}

/**
 * 在 Codex 的 `config.toml` 中幂等写入或更新指定 MCP 服务配置区块。
 *
 * @param {string} filePath Codex 配置文件路径
 * @param {string} serverName MCP 服务名称
 * @param {string} tomlBlock 包含起止标记的完整 TOML 区块
 * @param {string} backupLabel 备份标签
 * @returns {{ changed: boolean, backupPath: string | null }} 执行结果
 */
export function upsertCodexTomlMcpServer(filePath, serverName, tomlBlock, backupLabel) {
  const { start, end } = CUAFAST_CONFIG.tomlMarkers;
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "")
    : "";

  const markerPattern = new RegExp(
    `${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}`,
    "m",
  );

  let next;
  if (markerPattern.test(existing)) {
    next = existing.replace(markerPattern, tomlBlock);
  } else {
    const stripped = stripUnmarkedTomlServer(existing, serverName);
    next = stripped ? `${stripped}\n\n${tomlBlock}\n` : `${tomlBlock}\n`;
  }

  if (next === existing) {
    return { changed: false, backupPath: null };
  }
  const backupPath = backupFileBeforeWrite(filePath, backupLabel);
  writeTextAtomic(filePath, next);
  return { changed: true, backupPath };
}

/**
 * 幂等写入独立的文本文件（如独立的 SKILL.md 或独立规则文件）。
 *
 * @param {string} filePath 目标文件路径
 * @param {string} content 目标内容
 * @returns {{ changed: boolean }} 是否发生内容变更
 */
export function syncStandaloneFile(filePath, content) {
  const normalized = content.endsWith("\n") ? content : `${content}\n`;
  if (fs.existsSync(filePath)) {
    const current = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    if (current === normalized) {
      return { changed: false };
    }
  }
  writeTextAtomic(filePath, normalized);
  return { changed: true };
}

/**
 * 安全删除指定文件（存在才删除），并在父目录为空时顺带清理。
 *
 * @param {string} filePath 待删除文件路径
 * @param {boolean} removeEmptyParent 是否在父目录变空时删除父目录
 * @returns {{ changed: boolean }} 是否删除了文件
 */
export function removeStandaloneFile(filePath, removeEmptyParent = false) {
  if (!fs.existsSync(filePath)) {
    return { changed: false };
  }
  fs.rmSync(filePath, { force: true });
  if (removeEmptyParent) {
    const parent = path.dirname(filePath);
    if (fs.existsSync(parent) && fs.readdirSync(parent).length === 0) {
      fs.rmdirSync(parent);
    }
  }
  return { changed: true };
}
