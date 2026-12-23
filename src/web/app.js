/**
 * CuaFast 本地控制面板前端交互脚本（前端逻辑层）
 *
 * 职责单一：仅通过同源 `/api/*` 与本地后端通信，渲染驱动状态、急停开关、
 * 光标模式切换、进程管理与主题偏好，不直接触碰任何文件系统或底层逻辑。
 */

const THEME_STORAGE_KEY = "cuafast_panel_theme";

/** 当前最新的后端状态快照 */
let latestStatus = null;

/**
 * 统一发起 JSON API 请求并返回解析后的响应体。
 *
 * @param {string} url 接口路径
 * @param {string} [method="GET"] HTTP 请求方法
 * @param {object | null} [body=null] 请求体对象
 * @returns {Promise<object>} 响应 JSON
 */
async function requestApi(url, method = "GET", body = null) {
  const options = { method, headers: {} };
  if (body !== null) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data;
}

/**
 * 更新底部提示文案。
 *
 * @param {string} message 展示给用户的简短中文反馈
 */
function showToast(message) {
  const el = document.getElementById("toastMessage");
  if (el) {
    el.textContent = message;
  }
}

/**
 * 应用并持久化界面主题变量（支持浅色/深灰两套预设主题）。
 *
 * @param {string} theme 主题名（"light" 或 "slate"）
 */
function applyTheme(theme) {
  const normalized = theme === "slate" ? "slate" : "light";
  document.documentElement.setAttribute("data-theme", normalized);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // 忽略受限环境下的本地存储错误
  }
  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.theme === normalized));
  });
}

/**
 * 根据后端状态快照刷新全部卡片与能力指标。
 *
 * @param {object} data `/api/status` 返回的 `data` 字段
 */
function renderStatus(data) {
  latestStatus = data;

  const emergencyEl = document.getElementById("emergencyStatus");
  const emergencyHintEl = document.getElementById("emergencyHint");
  const emergencyBtn = document.getElementById("btnEmergencyToggle");
  const isStopped = Boolean(data.emergencyStop?.active);

  emergencyEl.textContent = isStopped ? "已急停暂停" : "正常运行";
  emergencyEl.className = `card-value ${isStopped ? "state-danger" : "state-ok"}`;
  emergencyHintEl.textContent = isStopped
    ? `当前原因：${data.emergencyStop.reason || "急停已生效"}`
    : "支持热键 Ctrl + Alt + Pause / F12 实时急停";
  emergencyBtn.textContent = isStopped ? "恢复运行" : "一键急停";
  emergencyBtn.className = `btn ${isStopped ? "btn-primary" : "btn-danger"}`;

  const cursorEl = document.getElementById("cursorModeStatus");
  const isMulti = data.settings?.cursorVisualMode === "multi-cursor";
  cursorEl.textContent = isMulti ? "多光标显示" : "后台静默";
  cursorEl.className = "card-value";

  const procList = Array.isArray(data.processes) ? data.processes : [];
  document.getElementById("processCount").textContent = `${procList.length} 个进程`;
  document.getElementById("processSummary").textContent =
    procList.length > 0
      ? procList.map((p) => `PID ${p.pid} (${p.mode})`).join(" · ")
      : "当前未检测到运行中的 CuaFast 驱动进程";

  const features = [
    { name: "跨进程前台互斥锁", val: data.settings?.crossProcessLock ? "已开启" : "已关闭" },
    { name: "用户动鼠标自动让路", val: data.settings?.userYield ? "已开启" : "已关闭" },
    { name: "极速输入引擎节拍", val: data.settings?.fastInput ? "已开启" : "传统节拍" },
    { name: "默认工具分层", val: data.settings?.toolProfile || "core" },
  ];
  const featureList = document.getElementById("featureList");
  featureList.innerHTML = features
    .map(
      (item) => `
      <div class="feature-item">
        <span class="feature-name">${item.name}</span>
        <span class="feature-val">${item.val}</span>
      </div>`,
    )
    .join("");
}

/**
 * 拉取最新状态并刷新页面。
 */
async function refreshStatus() {
  try {
    const res = await requestApi("/api/status");
    renderStatus(res.data);
  } catch (error) {
    showToast(`刷新失败：${error.message}`);
  }
}

/**
 * 绑定所有按钮与主题切换事件，并开启定时自动刷新。
 */
function initPanel() {
  let savedTheme = "light";
  try {
    savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || "light";
  } catch {
    savedTheme = "light";
  }
  applyTheme(savedTheme);

  document.querySelectorAll(".theme-btn").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.theme));
  });

  document.getElementById("btnEmergencyToggle").addEventListener("click", async () => {
    const nextActive = !Boolean(latestStatus?.emergencyStop?.active);
    try {
      const res = await requestApi("/api/emergency-stop", "POST", { active: nextActive });
      renderStatus(res.data);
      showToast(nextActive ? "已触发全局急停，所有自动化操作立即暂停" : "已解除急停，恢复正常运行");
    } catch (error) {
      showToast(`切换急停失败：${error.message}`);
    }
  });

  document.getElementById("btnModeSilent").addEventListener("click", async () => {
    try {
      const res = await requestApi("/api/cursor-mode", "POST", { mode: "silent" });
      renderStatus(res.data);
      showToast("已切换为后台静默模式（新会话或重启驱动后生效）");
    } catch (error) {
      showToast(`切换失败：${error.message}`);
    }
  });

  document.getElementById("btnModeMulti").addEventListener("click", async () => {
    try {
      const res = await requestApi("/api/cursor-mode", "POST", { mode: "multi-cursor" });
      renderStatus(res.data);
      showToast("已切换为多光标显示模式（新会话或重启驱动后生效）");
    } catch (error) {
      showToast(`切换失败：${error.message}`);
    }
  });

  document.getElementById("btnElevate").addEventListener("click", async () => {
    try {
      const res = await requestApi("/api/daemon/elevate", "POST", {});
      renderStatus(res.data);
      showToast(res.message || "已请求管理员权限启动共享守护进程");
    } catch (error) {
      showToast(`提权启动失败：${error.message}`);
    }
  });

  document.getElementById("btnStopAll").addEventListener("click", async () => {
    try {
      const res = await requestApi("/api/daemon/stop", "POST", {});
      renderStatus(res.data);
      const count = res.stoppedPids?.length || 0;
      showToast(count > 0 ? `已停止 ${count} 个驱动进程` : "当前没有运行中的驱动进程");
    } catch (error) {
      showToast(`停止进程失败：${error.message}`);
    }
  });

  document.getElementById("btnRefresh").addEventListener("click", () => {
    showToast("正在刷新状态...");
    void refreshStatus();
  });

  void refreshStatus();
  setInterval(() => void refreshStatus(), 3000);
}

initPanel();
