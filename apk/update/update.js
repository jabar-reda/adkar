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
  };

  if (typeof window !== "undefined") {
    window.ADKAR_UPDATE_LOGIC = api;
  }
})();
