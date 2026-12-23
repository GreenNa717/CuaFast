/**
 * CuaFast 极简本地控制面板后端 HTTP 服务模块（后端服务层）
 *
 * 严格遵循分层解耦与零多余依赖规范：
 * - 直接复用 Node.js 内置 `http` 模块，仅监听本机回环地址 `127.0.0.1`
 * - 提供状态查询、静默/多光标显示切换、全局一键急停/恢复、管理员提权守护启动与进程停用接口
 * - 静态资源独立指向 `src/web/` 目录，前后端完全分离
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { PROJECT_ROOT } from "../config/defaults.js";
import {
  collectRuntimeStatus,
  launchElevatedDaemon,
  mergeDriverConfigJson,
  setEmergencyStopState,
  stopAllDriverDaemons,
} from "./elevation.js";

/** 前端静态资源目录绝对路径 */
const WEB_ROOT = path.join(PROJECT_ROOT, "src", "web");

/** 静态文件扩展名与 MIME 类型映射表 */
const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
});

/**
 * 向 HTTP 响应写入标准 JSON 内容。
 *
 * @param {http.ServerResponse} res HTTP 响应对象
 * @param {number} statusCode HTTP 状态码
 * @param {object} payload 要序列化的 JSON 对象
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

/**
 * 读取并解析 POST 请求体 JSON 数据（限制最大 64 KB，防止异常大包）。
 *
 * @param {http.IncomingMessage} req HTTP 请求对象
 * @returns {Promise<Record<string, unknown>>} 解析后的请求体对象
 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.length > 64 * 1024) {
        reject(new Error("请求体过大"));
      }
    });
    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("JSON 格式无效"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * 托管 `src/web/` 下的前端静态文件，防止路径穿越。
 *
 * @param {http.ServerResponse} res HTTP 响应对象
 * @param {string} pathname 请求路径
 */
function serveStaticAsset(res, pathname) {
  const cleanName = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(WEB_ROOT, cleanName);
  if (!resolved.startsWith(WEB_ROOT) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    sendJson(res, 404, { ok: false, error: "资源不存在" });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(resolved).pipe(res);
}

/**
 * 处理 `/api/*` 后端业务接口路由。
 *
 * @param {http.IncomingMessage} req HTTP 请求对象
 * @param {http.ServerResponse} res HTTP 响应对象
 * @param {string} pathname 路由路径
 */
async function handleApiRequest(req, res, pathname) {
  try {
    if (req.method === "GET" && pathname === "/api/status") {
      sendJson(res, 200, { ok: true, data: collectRuntimeStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/emergency-stop") {
      const body = await readJsonBody(req);
      const active = Boolean(body.active);
      const reason = typeof body.reason === "string" && body.reason.trim()
        ? body.reason.trim()
        : "由本地控制面板一键触发";
      const state = setEmergencyStopState(active, reason);
      sendJson(res, 200, { ok: true, emergencyStop: state, data: collectRuntimeStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/cursor-mode") {
      const body = await readJsonBody(req);
      const mode = body.mode === "multi-cursor" ? "multi-cursor" : "silent";
      const patch =
        mode === "multi-cursor"
          ? {
              "cursor.badges": "on",
              "cursor.float": "off",
              "cursor.halo": "on",
              "cursor.rotate": "off",
            }
          : {
              "cursor.badges": "off",
              "cursor.float": "off",
              "cursor.halo": "off",
              "cursor.rotate": "off",
            };
      mergeDriverConfigJson(patch);
      sendJson(res, 200, { ok: true, mode, data: collectRuntimeStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/daemon/elevate") {
      const result = launchElevatedDaemon();
      sendJson(res, 200, { ok: true, ...result, data: collectRuntimeStatus() });
      return;
    }

    if (req.method === "POST" && pathname === "/api/daemon/stop") {
      const result = stopAllDriverDaemons();
      sendJson(res, 200, { ok: true, ...result, data: collectRuntimeStatus() });
      return;
    }

    sendJson(res, 404, { ok: false, error: `未知接口: ${req.method} ${pathname}` });
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * 创建并启动 CuaFast 本地状态控制面板 HTTP 服务（仅监听 `127.0.0.1`）。
 *
 * @param {{ host?: string, port?: number }} [options] 监听地址与端口（默认 `127.0.0.1:47821`）
 * @returns {Promise<{ server: http.Server, url: string, port: number }>} 已启动的服务实例与访问地址
 */
export function startControlPanelServer(options = {}) {
  const host = options.host || "127.0.0.1";
  const port = Number.isInteger(options.port) ? options.port : 47821;

  const server = http.createServer((req, res) => {
    const urlObj = new URL(req.url || "/", `http://${host}:${port}`);
    if (urlObj.pathname.startsWith("/api/")) {
      void handleApiRequest(req, res, urlObj.pathname);
      return;
    }
    serveStaticAsset(res, urlObj.pathname);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === "object" && addr ? addr.port : port;
      resolve({ server, url: `http://${host}:${actualPort}`, port: actualPort });
    });
  });
}
