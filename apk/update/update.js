(() => {
  "use strict";

  const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
  const UPDATE_STORAGE_KEY = "adkar.update.v1";
  const DEFAULT_REPO = "jabar-reda/adkar";

  function parseVersion(tag) {
    if (typeof tag !== "string") return "";
    return tag.replace(/^v/, "").trim();
  }

  function compareVersions(a, b) {
    const pa = String(a).split(".").map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).split(".").map((n) => Number.parseInt(n, 10) || 0);
    const len = Math.max(pa.length, pb.length);
    for (let i = 0; i < len; i += 1) {
      const na = pa[i] ?? 0;
      const nb = pb[i] ?? 0;
      if (na < nb) return -1;
      if (na > nb) return 1;
    }
    return 0;
  }

  function isCheckDue(lastCheckMs, nowMs, intervalMs) {
    if (typeof lastCheckMs !== "number" || !Number.isFinite(lastCheckMs)) return true;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return true;
    if (typeof intervalMs !== "number" || !Number.isFinite(intervalMs) || intervalMs <= 0) return true;
    return nowMs - lastCheckMs >= intervalMs;
  }

  function pickApkAsset(release) {
    const assets = release && Array.isArray(release.assets) ? release.assets : [];
    for (const asset of assets) {
      const name = typeof asset?.name === "string" ? asset.name.toLowerCase() : "";
      const url = typeof asset?.browser_download_url === "string" ? asset.browser_download_url : "";
      if (name.endsWith(".apk") && url) return url;
    }
    return null;
  }

  function buildReleaseUrl(repo) {
    return `https://api.github.com/repos/${repo}/releases/latest`;
  }

  async function fetchLatestRelease(repo, fetchImpl) {
    try {
      const fn = typeof fetchImpl === "function" ? fetchImpl : fetch;
      const response = await fn(buildReleaseUrl(repo), {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!response || !response.ok) return null;
      return await response.json();
    } catch (_error) {
      return null;
    }
  }

  function openDownloadUrl(url, cap, win) {
    if (typeof url !== "string" || !url) return "none";
    try {
      const browser = cap?.Plugins?.Browser;
      if (browser && typeof browser.open === "function") {
        void browser.open({ url });
        return "browser";
      }
    } catch (_error) {
      /* fall through */
    }
    try {
      if (win && typeof win.open === "function") {
        win.open(url, "_blank", "noopener");
        return "window";
      }
    } catch (_error) {
      /* ignore */
    }
    return "none";
  }

  const api = {
    CHECK_INTERVAL_MS,
    UPDATE_STORAGE_KEY,
    DEFAULT_REPO,
    parseVersion,
    compareVersions,
    isCheckDue,
    pickApkAsset,
    buildReleaseUrl,
    fetchLatestRelease,
    openDownloadUrl,
  };

  if (typeof window !== "undefined") {
    window.ADKAR_UPDATE_LOGIC = api;
  }

  async function readStorage(key) {
    try {
      if (window.ADKAR_STORAGE && typeof window.ADKAR_STORAGE.get === "function") {
        return await window.ADKAR_STORAGE.get(key);
      }
      return window.localStorage.getItem(key);
    } catch (_error) {
      return null;
    }
  }

  async function writeStorage(key, value) {
    try {
      if (window.ADKAR_STORAGE && typeof window.ADKAR_STORAGE.set === "function") {
        await window.ADKAR_STORAGE.set(key, value);
        return;
      }
      window.localStorage.setItem(key, value);
    } catch (_error) {
      /* ignore */
    }
  }

  function readConfig() {
    const cfg = window.ADKAR_UPDATE_CONFIG;
    if (!cfg || typeof cfg !== "object") return null;
    const repo = typeof cfg.repo === "string" && cfg.repo ? cfg.repo : DEFAULT_REPO;
    const version = typeof cfg.version === "string" ? cfg.version : "";
    if (!version) return null;
    return { repo, version };
  }

  function showNotice(version, url) {
    if (!document || !document.body) return;
    if (document.getElementById("adkar-update-notice")) return;

    const notice = document.createElement("div");
    notice.id = "adkar-update-notice";
    notice.setAttribute("role", "status");
    notice.setAttribute("dir", "rtl");

    const text = document.createElement("p");
    text.className = "adkar-update-text";
    text.textContent = `توجد نسخة جديدة (${version}). يمكنك تحميلها الآن.`;

    const actions = document.createElement("div");
    actions.className = "adkar-update-actions";

    const downloadBtn = document.createElement("button");
    downloadBtn.type = "button";
    downloadBtn.className = "adkar-update-btn adkar-update-btn-primary";
    downloadBtn.textContent = "تحميل الآن";
    downloadBtn.addEventListener("click", () => {
      openDownloadUrl(url, window.Capacitor, window);
    });

    const laterBtn = document.createElement("button");
    laterBtn.type = "button";
    laterBtn.className = "adkar-update-btn adkar-update-btn-secondary";
    laterBtn.textContent = "لاحقًا";
    laterBtn.addEventListener("click", () => {
      notice.remove();
    });

    actions.append(downloadBtn, laterBtn);
    notice.append(text, actions);
    document.body.appendChild(notice);
  }

  async function runCheck(force) {
    try {
      const config = readConfig();
      if (!config) return;

      const raw = await readStorage(UPDATE_STORAGE_KEY);
      let state = {};
      if (typeof raw === "string" && raw) {
        try {
          state = JSON.parse(raw);
        } catch (_error) {
          state = {};
        }
      }

      const now = Date.now();
      if (!force && !isCheckDue(state.lastCheck, now, CHECK_INTERVAL_MS)) return;

      state.lastCheck = now;
      await writeStorage(UPDATE_STORAGE_KEY, JSON.stringify(state));

      const release = await fetchLatestRelease(config.repo);
      if (!release) return;

      const latest = parseVersion(typeof release.tag_name === "string" ? release.tag_name : "");
      if (!latest) return;
      if (compareVersions(config.version, latest) >= 0) return;

      const url = pickApkAsset(release);
      if (!url) return;

      if (state.notifiedVersion === latest) return;
      state.notifiedVersion = latest;
      state.latestVersion = latest;
      state.latestUrl = url;
      await writeStorage(UPDATE_STORAGE_KEY, JSON.stringify(state));

      showNotice(latest, url);
    } catch (_error) {
      /* silent */
    }
  }

  function bootstrap() {
    if (typeof document === "undefined") return;
    if (!window.ADKAR_UPDATE_CONFIG) return;

    const start = () => {
      void runCheck(false);
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", start, { once: true });
    } else {
      start();
    }

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        void runCheck(false);
      }
    });
  }

  bootstrap();
})();
