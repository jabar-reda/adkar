import json
import re
import shutil
import sys
from pathlib import Path


DEFAULT_WWW_DIR = Path(__file__).resolve().parent / "www"
UPDATE_DIR_NAME = "update"
REPO = "jabar-reda/adkar"


def fail(message: str) -> None:
    print(f"[inject-update] {message}", file=sys.stderr)
    raise SystemExit(1)


def inject_csp(html: str) -> str:
    marker = "connect-src https://api.github.com"
    if marker in html:
        return html
    needle = "img-src 'self' data:"
    if needle not in html:
        fail("CSP img-src directive not found in index.html")
    return html.replace(needle, f"img-src 'self' data:; {marker}", 1)


def inject_before(html: str, closing_tag: str, snippet: str) -> str:
    if snippet.strip() in html:
        return html
    idx = html.lower().rfind(closing_tag.lower())
    if idx == -1:
        fail(f"{closing_tag} not found in index.html")
    return html[:idx] + snippet + html[idx:]


def update_app_version(www_dir: Path, version: str) -> None:
    config_path = www_dir / "app" / "storage" / "config.js"
    if not config_path.exists():
        fail(f"config.js not found: {config_path}")
    text = config_path.read_text(encoding="utf-8")
    new_text, count = re.subn(r'(version:\s*")[^"]+(")', rf"\g<1>{version}\2", text, count=1)
    if count != 1:
        fail("Could not update appMeta.version in config.js")
    if new_text != text:
        config_path.write_text(new_text, encoding="utf-8")


def main() -> None:
    if len(sys.argv) < 2:
        fail("Usage: inject_update.py <VERSION> [WWW_DIR]")
    version = sys.argv[1].strip()
    if not version:
        fail("VERSION must not be empty")
    www_dir = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else DEFAULT_WWW_DIR

    index_path = www_dir / "index.html"
    if not index_path.exists():
        fail(f"index.html not found: {index_path}")

    source_update_dir = Path(__file__).resolve().parent / "update"
    target_update_dir = www_dir / UPDATE_DIR_NAME
    target_update_dir.mkdir(parents=True, exist_ok=True)

    for name in ("update.js", "update.css"):
        src = source_update_dir / name
        if not src.exists():
            fail(f"Missing update asset: {src}")
        shutil.copy2(src, target_update_dir / name)

    config = f"window.ADKAR_UPDATE_CONFIG = {json.dumps({'repo': REPO, 'version': version}, ensure_ascii=False)};\n"
    (target_update_dir / "update-config.js").write_text(config, encoding="utf-8")

    update_app_version(www_dir, version)

    html = index_path.read_text(encoding="utf-8")
    html = inject_csp(html)
    html = inject_before(
        html,
        "</head>",
        '  <link rel="stylesheet" href="update/update.css">\n'
        '  <script src="update/update-config.js"></script>\n',
    )
    html = inject_before(
        html,
        "</body>",
        '  <script src="update/update.js" defer></script>\n',
    )
    index_path.write_text(html, encoding="utf-8")
    print(f"[inject-update] injected update check for v{version} into {index_path}")


if __name__ == "__main__":
    main()
