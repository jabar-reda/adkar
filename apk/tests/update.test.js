const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(
  path.join(__dirname, "..", "update", "update.js"),
  "utf8",
);
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const L = sandbox.window.ADKAR_UPDATE_LOGIC;

async function main() {
  assert.equal(L.parseVersion("v1.2.0"), "1.2.0");
  assert.equal(L.parseVersion("1.2.0"), "1.2.0");
  assert.equal(L.compareVersions("1.1.3", "1.1.4"), -1);
  assert.equal(L.compareVersions("1.2.0", "1.1.9"), 1);
  assert.equal(L.compareVersions("1.1.3", "1.1.3"), 0);
  assert.equal(L.compareVersions("1.2", "1.2.0"), 0);

  assert.equal(L.isCheckDue(1000, 1000 + 86399999, 86400000), false);
  assert.equal(L.isCheckDue(1000, 1000 + 86400000, 86400000), true);
  assert.equal(L.isCheckDue(null, Date.now(), 86400000), true);
  assert.equal(L.isCheckDue(undefined, Date.now(), 86400000), true);

  const rel = {
    assets: [
      { name: "checksum.sha256", browser_download_url: "https://x/s" },
      { name: "adkar-v1.1.4.apk", browser_download_url: "https://x/adkar-v1.1.4.apk" },
    ],
  };
  assert.equal(L.pickApkAsset(rel), "https://x/adkar-v1.1.4.apk");
  assert.equal(L.pickApkAsset({ assets: [] }), null);
  assert.equal(L.pickApkAsset({}), null);

  assert.equal(
    L.buildReleaseUrl("jabar-reda/adkar"),
    "https://api.github.com/repos/jabar-reda/adkar/releases/latest",
  );

  let seen = "";
  const ok = await L.fetchLatestRelease("jabar-reda/adkar", async (url) => {
    seen = url;
    return { ok: true, json: async () => rel };
  });
  assert.equal(seen, L.buildReleaseUrl("jabar-reda/adkar"));
  assert.deepEqual(ok, rel);

  assert.equal(
    await L.fetchLatestRelease("r", async () => {
      throw new Error("offline");
    }),
    null,
  );
  assert.equal(await L.fetchLatestRelease("r", async () => ({ ok: false })), null);

  assert.equal(L.openDownloadUrl("https://x/a.apk", null, { open: () => {} }), "window");
  assert.equal(
    L.openDownloadUrl(
      "https://x/a.apk",
      { Plugins: { Browser: { open: async () => {} } } },
      { open: () => {} },
    ),
    "browser",
  );
  assert.equal(L.openDownloadUrl("https://x/a.apk", null, {}), "none");

  console.log("ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
