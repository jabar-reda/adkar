# تنبيه تحديث APK Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** إشعار داخل تطبيق APK فقط عند وجود إصدار أحدث على GitHub Releases، مع زر يفتح رابط تحميل أحدث APK، دون أي تغيير في نسخة ويب الحاسوب.

**Architecture:** وحدة JavaScript مستقلة تحت `apk/update/` تعمل داخل WebView المبني بواسطة Capacitor 8. الأجزاء النقية (مقارنة الإصدارات، نافذة 24 ساعة، اختيار أصل APK) تُختبر في Node؛ سكربت Python يحقن الوحدة والـ CSS و`connect-src` في النسخة المنسوخة `apk/www/index.html` أثناء CI فقط. لا تلمس ملفات الويب في الجذر.

**Tech Stack:** JavaScript (ES2022، IIFE، `window` global)، Python 3 (CI)، Node test runner + `vm` + `assert`، Capacitor 8 (`@capacitor/browser`)، GitHub Releases REST API v3.

**Spec:** `docs/superpowers/specs/2026-12-20-apk-update-notice-design.md`

## Global Constraints

- لا تعديل على الإطلاق على: `index.html`, `app/**`, `tests/tests.js`, `package.json`, `CHANGELOG.md` (جذر المستودع).
- لا تنزيل ملف، لا تثبيت، لا إذن إشعارات نظام، لا كود Java، لا WorkManager.
- لا توكن GitHub؛ الطلب عام إلى `https://api.github.com/repos/jabar-reda/adkar/releases/latest`.
- نافذة الفحص `CHECK_INTERVAL_MS = 86400000`؛ مفتاح التخزين `adkar.update.v1`.
- كل أسماء الملفات والمسارات أدناه Relative من جذر المستودع، وتفاصيل المسارات حالة حساسة.
- الترتيب في CI: نسخ الملفات الثابتة → حقن التحديث → `npx cap add android` → بناء.

## Review Focus

| الحالة | السلوك المتوقع | الاختبار الذي يثبته |
|---|---|---|
| الشبكة/API فاشل | لا رسالة، لا استثناء مُسرَّح، التطبيق يعمل | `fetchLatestRelease` مع stub يرمي → `null` (Task 1) |
| إصدار مساوٍ أو أقل | لا رسالة | `compareVersions("1.1.3","1.1.3") === 0` و`("1.1.3","1.1.4") === -1` (Task 1) |
| إصدار أعلى بلا أصل `.apk` | لا رابط، لا رسالة | `pickApkAsset({assets:[]}) === null` (Task 1) |
| فتح التطبيق عدة مرات بنفس اليوم | فحص واحد فقط | `isCheckDue` عند أقل من 24 ساعة → `false` (Task 1) |
| `@capacitor/browser` غير متاح | سقوط إلى `window.open` | `openDownloadUrl` مع `cap = null` يُرجع `"window"` (Task 2) |
| الحقن يتكرر في CI | لا تكرار لوسوم السكربت/`connect-src` | اختبار idempotency في `test_inject_update.py` (Task 2) |

---

### Task 1: دوال التحديث النقية واختباراتها

**Files:**
- Create: `apk/update/update.js`
- Create: `apk/tests/update.test.js`
- Modify: `apk/package.json` (أضف `"scripts": { "test": "node tests/update.test.js" }`)
- Commit معاً: `docs/superpowers/specs/2026-12-20-apk-update-notice-design.md` و`docs/superpowers/plans/2026-12-20-apk-update-notice.md`

**Interfaces:**
- Consumes: لا شيء.
- Produces: على `window.ADKAR_UPDATE_LOGIC` (وقابل للاستيراد عبر `vm` بـ `window` وهمي):
  - `parseVersion(tag: string): string` — يشيل بادئة `v` بصيغة `v?` فقط.
  - `compareVersions(a: string, b: string): -1|0|1` — مقارنة عددية جزئية (`1.2` ≡ `1.2.0`).
  - `isCheckDue(lastCheckMs: number, nowMs: number, intervalMs: number): boolean` — `true` فقط عند `nowMs - lastCheckMs >= intervalMs`، و`false` إذا `lastCheckMs` غير رقم.
  - `pickApkAsset(release: {assets?: Array<{name: string, browser_download_url: string}>}): string|null` — أول أصل ينتهي بـ `.apk` (حالة غير حساسة)، وإلا `null`.
  - `buildReleaseUrl(repo: string): string` — `https://api.github.com/repos/${repo}/releases/latest`.
  - `fetchLatestRelease(repo: string, fetchImpl: Function): Promise<object|null>` — يستدعي `fetchImpl(buildReleaseUrl(repo))`، يُرجع JSON عند `response.ok`، وإلا `null`؛ يمسك كل الاستثناءات.
  - الثوابت: `CHECK_INTERVAL_MS = 86400000`, `UPDATE_STORAGE_KEY = "adkar.update.v1"`, `DEFAULT_REPO = "jabar-reda/adkar"`.

- [ ] **Step 1: اكتب الاختبار الفاشل**

في `apk/tests/update.test.js` (CommonJS، `assert/strict` + `vm`):
```js
const source = fs.readFileSync(path.join(__dirname, "..", "update", "update.js"), "utf8");
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const L = sandbox.window.ADKAR_UPDATE_LOGIC;
assert.equal(L.parseVersion("v1.2.0"), "1.2.0");
assert.equal(L.compareVersions("1.1.3", "1.1.4"), -1);
assert.equal(L.compareVersions("1.2.0", "1.1.9"), 1);
assert.equal(L.compareVersions("1.1.3", "1.1.3"), 0);
assert.equal(L.isCheckDue(1000, 1000 + 86399999, 86400000), false);
assert.equal(L.isCheckDue(1000, 1000 + 86400000, 86400000), true);
assert.equal(L.isCheckDue(null, Date.now(), 86400000), true);
const rel = { assets: [
  { name: "checksum.sha256", browser_download_url: "https://x/s" },
  { name: "adkar-v1.1.4.apk", browser_download_url: "https://x/adkar-v1.1.4.apk" }
] };
assert.equal(L.pickApkAsset(rel), "https://x/adkar-v1.1.4.apk");
assert.equal(L.pickApkAsset({ assets: [] }), null);
assert.equal(L.buildReleaseUrl("jabar-reda/adkar"),
  "https://api.github.com/repos/jabar-reda/adkar/releases/latest");
```
وأضف اختبار `fetchLatestRelease` داخل `async function main()` مع stub:
```js
let seen = "";
const ok = await L.fetchLatestRelease("jabar-reda/adkar", async (url) => {
  seen = url; return { ok: true, json: async () => rel };
});
assert.equal(seen, L.buildReleaseUrl("jabar-reda/adkar"));
assert.deepEqual(ok, rel);
assert.equal(await L.fetchLatestRelease("r", async () => { throw new Error("offline"); }), null);
assert.equal(await L.fetchLatestRelease("r", async () => ({ ok: false })), null);
main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: شغّل الاختبار وتأكد أنه يفشل**

Run: `npm --prefix apk test`
Expected: FAIL — `Cannot find module .../apk/update/update.js` أو `ADKAR_UPDATE_LOGIC غير معرّف`.

- [ ] **Step 3: نفّذ الدوال النقية في `apk/update/update.js`**

اكتب IIFE يضع الكائن `ADKAR_UPDATE_LOGIC` على `window`، ويحتوي الثوابت والدوال السابقة حرفيًا. لا تضف أي وصول إلى `document` في هذه المرحلة (سيُضاف في Task 2)؛ الهدف أن يبقى قابلاً للتحميل في `vm`.

- [ ] **Step 4: شغّل الاختبار وتأكد أنه ينجح**

Run: `npm --prefix apk test`
Expected: PASS بلا أخطاء.

- [ ] **Step 5: commit**

```bash
git add apk/package.json apk/update/update.js apk/tests/update.test.js docs/superpowers
git commit -m "feat(apk): add pure update-check helpers and tests"
```

---

### Task 2: رسالة التنبيه وحقنها في بناء APK فقط

**Files:**
- Modify: `apk/update/update.js` (أضف bootstrap + `openDownloadUrl`)
- Create: `apk/update/update.css`
- Create: `apk/inject_update.py`
- Create: `apk/tests/test_inject_update.py`
- Modify: `apk/package.json` (وسّع سكربت `test` ليشمل `python3 -m unittest discover -s tests -p "test_*.py"` بعد اختبار Node)

**Interfaces:**
- Consumes: `window.ADKAR_UPDATE_LOGIC` من Task 1، و`window.ADKAR_UPDATE_CONFIG = { repo: string, version: string }` من الملف المولّد.
- Produces:
  - `L.openDownloadUrl(url: string, cap: any, win: any): "browser"|"window"|"none"` — يستدعي `cap?.Plugins?.Browser?.open({url})` إن وُجد (يُرجع `"browser"`)، وإلا `win.open(url, "_blank", "noopener")` (يُرجع `"window"`)، وإلا `"none"`؛ يمسك الاستثناءات ويرجع `"none"`.
  - `python3 apk/inject_update.py <VERSION> [WWW_DIR]` — `WWW_DIR` افتراضياً `apk/www`. ينسخ `apk/update/update.js` و`update.css` إلى `WWW_DIR/update/`، يكتب `WWW_DIR/update/update-config.js` بالشكل `window.ADKAR_UPDATE_CONFIG = {"repo":"jabar-reda/adkar","version":"<VERSION>"};`، ويعدّل `WWW_DIR/index.html`:
    - يستبدل `img-src 'self' data:` بـ `img-src 'self' data:; connect-src https://api.github.com;` داخل وسم CSP إن لم تكن `connect-src` موجودة.
    - يُدرج `<link rel="stylesheet" href="update/update.css">` و`<script src="update/update-config.js"></script>` قبل `</head>`.
    - يُدرج `<script src="update/update.js" defer></script>` قبل `</body>`.
    - يفشل برسالة واضحة إن لم يُعثر على أي نقطة إدراج، ويكون idempotent (لا تكرار عند إعادة التشغيل).

- [ ] **Step 1: اكتب اختبار الحقن الفاشل**

`apk/tests/test_inject_update.py` يستخدم `tempfile` و`subprocess`: ينشئ مجلداً مؤقتاً فيه `index.html` نسخة من جذر المشروع، يستدعي السكربت بالنسخة `1.1.4` والمجلد المؤقت، ثم يؤكد:
```python
html = (tmp / "index.html").read_text(encoding="utf-8")
assert "connect-src https://api.github.com;" in html
assert html.count('src="update/update.js"') == 1
assert html.count('href="update/update.css"') == 1
assert '"version":"1.1.4"' in (tmp / "update" / "update-config.js").read_text(encoding="utf-8")
subprocess.run([sys.executable, script, "1.1.4", str(tmp)], check=True)
html2 = (tmp / "index.html").read_text(encoding="utf-8")
assert html2 == html  # idempotency
```

- [ ] **Step 2: حدّث سكربت الاختبار وشغّله ليُظهر الفشل**

Run: `npm --prefix apk test`
Expected: FAIL — السكربت `apk/inject_update.py` غير موجود.

- [ ] **Step 3: نفّذ `apk/inject_update.py`**

استخدم `pathlib` و`shutil` و`sys`؛ اقرأ/اكتب بصيغة UTF-8 صريحة (`encoding="utf-8"`) لأن السكربت يتعامل مع نص عربي موجود في `index.html`. لا تلمس ملف `index.html` في الجذر أبداً.

- [ ] **Step 4: أضف `openDownloadUrl` واختباره**

أضف الدالة إلى `ADKAR_UPDATE_LOGIC`، وأضف في `apk/tests/update.test.js` داخل `main()`:
```js
assert.equal(L.openDownloadUrl("https://x/a.apk", null, { open: () => {} }), "window");
assert.equal(L.openDownloadUrl("https://x/a.apk",
  { Plugins: { Browser: { open: async () => {} } } }, { open: () => {} }), "browser");
assert.equal(L.openDownloadUrl("https://x/a.apk", null, {}), "none");
```

- [ ] **Step 5: نفّذ bootstrap العرض في `apk/update/update.js`**

داخل IIFE، بعد تعريف الكائن: إن كان `document` و`ADKAR_UPDATE_CONFIG` موجودين، عند `DOMContentLoaded` (أو فوراً إن كان المستند جاهزاً) استدعِ دالة `run()`:
- اقرأ `lastCheck` من `window.ADKAR_STORAGE` إن وُجد وإلا `localStorage` (مع `try/catch`)، وإن كانت `isCheckDue(lastCheck, Date.now(), CHECK_INTERVAL_MS)` فاحفظ الوقت الحالي وابدأ الفحص.
- استدعِ `fetchLatestRelease(config.repo, (url) => fetch(url))`؛ عند `null` أو `pickApkAsset` يُرجع `null` أو `compareVersions(config.version, parseVersion(release.tag_name)) >= 0` ⇒ ارجع بصمت.
- أنشئ عنصر الرسالة (`div` بـ `id="adkar-update-notice"`، `role="status"`) داخل `body`، يحوي نصاً عربياً `توجد نسخة جديدة (X). يمكنك تحميلها الآن.`، وزر «تحميل الآن» يستدعي `openDownloadUrl(assetUrl, window.Capacitor, window)`, وزر «لاحقًا» يزيل العنصر.
- اربط أيضاً بـ `visibilitychange` (عند `document.visibilityState === "visible"`) بنفس المنطق المحمي بنافذة 24 ساعة.
- لا تعرض أي رسالة عند أي استثناء.

- [ ] **Step 6: أنشئ `apk/update/update.css`**

نسق بسيط: شريط ثابت أسفل الشاشة، خلفية خضراء داكنة `#0d6a4d` ونص أبيض، زر «تحميل الآن» بارز، زر «لاحقًا» خفيف، `dir="rtl"`. استخدم بادئة `adkar-update-` لكل الأسماء لتجنب التصادم مع `app/styles.css`.

- [ ] **Step 7: شغّل كل الاختبارات وتأكد من النجاح**

Run: `npm --prefix apk test`
Expected: PASS (Node + Python معاً).

- [ ] **Step 8: تحقق سريع من idempotency يدوياً**

Run: `python3 -m py_compile apk/inject_update.py`
Expected: لا إخراج، رمز خروج 0.

- [ ] **Step 9: commit**

```bash
git add apk/update apk/tests apk/inject_update.py apk/package.json
git commit -m "feat(apk): inject update notice into APK build only"
```

---

### Task 3: إضافة @capacitor/browser داخل apk فقط

**Files:**
- Modify: `apk/package.json`
- Modify: `apk/package-lock.json`

**Interfaces:**
- Consumes: `L.openDownloadUrl` من Task 2 الذي يقرأ `window.Capacitor.Plugins.Browser`.
- Produces: الحزمة `@capacitor/browser` بإصدار `^8.0.0` ضمن تبعيات `apk/` فقط.

- [ ] **Step 1: ثبّت الحزمة وحدّث قفل الحزم**

Run: `npm install --prefix apk @capacitor/browser@^8.0.0`
Expected: يضيف السطر إلى `apk/package.json` ويحدّث `apk/package-lock.json`. (الاعتماد مُوافق عليه في التصميم المعتمد.)

- [ ] **Step 2: تحقق من التوافق والاختبارات**

Run: `npm --prefix apk ls @capacitor/browser @capacitor/core`
Expected: كلاهما بإصدار 8.x، بلا تحذيرات-peer.

Run: `npm --prefix apk test`
Expected: PASS.

- [ ] **Step 3: commit**

```bash
git add apk/package.json apk/package-lock.json
git commit -m "chore(apk): add capacitor browser plugin"
```

---

### Task 4: ربط الحقن والاختبارات في CI

**Files:**
- Modify: `.github/workflows/apk.yml`

**Interfaces:**
- Consumes: `npm test` من `apk/package.json` و`apk/inject_update.py` من Task 2، ورقم الإصدار من الخطوة الحالية `steps.version.outputs.version`.

- [ ] **Step 1: أضف خطوة اختبار APK بعد `npm ci`**

ضمن job `build-apk`، بعد خطوة «تثبيت التبعيات من lock file»، أضف:
```yaml
      - name: اختبارات APK
        working-directory: apk
        run: npm test
```

- [ ] **Step 2: أضف خطوة الحقن بعد نسخ الملفات الثابتة**

بعد خطوة «نسخ الملفات الثابتة»، وقبل «إنشاء منصة أندرويد»، أضف:
```yaml
      - name: حقن فحص التحديث في APK
        env:
          VERSION: ${{ steps.version.outputs.version }}
        run: python3 apk/inject_update.py "$VERSION"
```

- [ ] **Step 3: تحقق محلي من صحة YAML وسلامة الترتيب**

Run: `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/apk.yml', encoding='utf-8')); print('ok')"`
Expected: `ok`. ثم تحقق بالعين أن ترتيب الخطوات: نسخ الملفات → الحقن → `npx cap add android`.

- [ ] **Step 4: commit**

```bash
git add .github/workflows/apk.yml
git commit -m "ci(apk): inject update notice and run apk tests"
```

---

### Task 5: التحقق النهائي وعزل الويب

**Files:** لا ملفات جديدة.

**Interfaces:**
- Consumes: كل Tasks السابقة.

- [ ] **Step 1: شغّل اختبارات الويب كما كانت**

Run: `npm test`
Expected: PASS — نفس النتيجة السابقة، لأن `tests/tests.js` لم يُلمس.

- [ ] **Step 2: شغّل فحص التنسيق/الأنواع**

Run: `npm run check`
Expected: PASS (أو نفس حالة التحذير السابقة إن وُجدت؛ لا أخطاء جديدة).

- [ ] **Step 3: شغّل اختبارات APK**

Run: `npm --prefix apk test`
Expected: PASS.

- [ ] **Step 4: تأكد أن ملفات الويب لم تتغير**

Run: `git diff --name-only HEAD~4..HEAD`
Expected: القائمة تحتوي فقط على `apk/**`, `.github/workflows/apk.yml`, `docs/superpowers/**`. لا يظهر فيها `index.html` ولا `app/` ولا `tests/tests.js` ولا `package.json` في الجذر.

- [ ] **Step 5: أبلغ المستخدم بخطوات التحقق على جهازه**

اذكر له: بعد بناء APK وتثبيته، افتح التطبيق؛ إن وُجد إصدار أعلى ستظهر رسالة «توجد نسخة جديدة…»؛ اضغط «تحميل الآن» فيُفتح رابط التنزيل في المتصفح. لا حاجة لإذن إشعارات.
