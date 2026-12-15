"""Acquire allowlisted official sources and publish only reviewed paraphrases."""

import argparse
import hashlib
import json
import re
import sqlite3
import subprocess
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import UTC, datetime
from html.parser import HTMLParser
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

import httpx

API = Path(__file__).resolve().parents[1]
PACKAGE = API / "src/gridpulse/knowledge"
SOURCES = PACKAGE / "sources.json"
MAX_BYTES = 24 * 1024 * 1024
HOSTS = {"nepra.org.pk", "www.nepra.org.pk", "ke.com.pk", "www.ke.com.pk", "www.energy.gov"}
BLOCKS = {"p", "div", "section", "li", "td", "th", "br", "h1", "h2", "h3", "h4", "h5", "details"}
HIDDEN = {"script", "style", "noscript", "svg", "template", "header", "footer", "nav"}


def clean(value):
    value = unicodedata.normalize("NFKC", value)
    return re.sub(r"\s+", " ", "".join(c for c in value if c.isprintable() or c.isspace())).strip()


class WebText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.buffer = []
        self.hidden = []

    def flush(self):
        text = clean(" ".join(self.buffer))
        if text:
            self.parts.append(text)
        self.buffer.clear()

    def handle_starttag(self, tag, attrs):
        if tag in HIDDEN:
            self.hidden.append(tag)
        if tag in BLOCKS:
            self.flush()

    def handle_endtag(self, tag):
        if self.hidden and tag == self.hidden[-1]:
            self.hidden.pop()
        if tag in BLOCKS:
            self.flush()

    def handle_data(self, data):
        if not self.hidden:
            self.buffer.append(data)


def check_url(url):
    parsed = urlsplit(str(url))
    if parsed.scheme != "https" or parsed.hostname not in HOSTS or parsed.username or parsed.port:
        raise ValueError("Unapproved official source URL.")


def cache(source, directory, refresh):
    record = directory / (source["id"] + ".meta.json")
    if record.exists() and not refresh:
        cached = json.loads(record.read_bytes())
        raw = directory / cached["file"]
        if raw.is_file() and hashlib.sha256(raw.read_bytes()).hexdigest() == cached["sha256"]:
            return cached
    with httpx.Client(timeout=httpx.Timeout(25, connect=8), follow_redirects=False) as client:
        url = source["url"]
        for _ in range(4):
            check_url(url)
            with client.stream(
                "GET", url, headers={"User-Agent": "GridPulse-Energy-Guide/1.0"}
            ) as response:
                if response.is_redirect and response.next_request:
                    url = str(response.next_request.url)
                    continue
                response.raise_for_status()
                raw = bytearray()
                for chunk in response.iter_bytes():
                    raw.extend(chunk)
                    if len(raw) > MAX_BYTES:
                        raise ValueError("Source exceeds size limit.")
                break
        else:
            raise ValueError("Too many redirects.")
    pdf = raw.startswith(b"%PDF-")
    if (
        not pdf
        and b"<html" not in raw[:4096].lower()
        and b"<!doctype html" not in raw[:4096].lower()
    ):
        raise ValueError("Unexpected source format.")
    if not pdf and urlsplit(source["url"]).path.lower().endswith(".pdf"):
        raise ValueError("Official PDF returned an HTML page.")
    filename = source["id"] + (".pdf" if pdf else ".html")
    (directory / filename).write_bytes(raw)
    details = {
        "source_url": source["url"],
        "resolved_url": url,
        "retrieved_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "file": filename,
    }
    record.write_text(json.dumps(details, indent=2), encoding="utf-8")
    return details


def extract(source, directory, *, refresh):
    details = cache(source, directory, refresh)
    if details["source_url"] != source["url"]:
        raise ValueError("Source URL changed. Acquire a new copy with --refresh.")
    source_file = directory / details["file"]
    extract_file = directory / (source["id"] + ".text.json")
    if extract_file.exists() and not refresh:
        saved = json.loads(extract_file.read_bytes())
        if saved["sha256"] == details["sha256"] and any(saved["pages"]):
            return details, saved["pages"]
    if source_file.suffix == ".pdf":
        result = subprocess.run(
            ["node", str(Path(__file__).with_name("extract_guide_pdf.mjs")), str(source_file)],
            capture_output=True,
            check=True,
            timeout=55,
        )
        pages = [clean(page) for page in json.loads(result.stdout)]
    else:
        parser = WebText()
        parser.feed(source_file.read_text(encoding="utf-8", errors="replace"))
        parser.flush()
        pages = list(dict.fromkeys(parser.parts))
    extract_file.write_text(
        json.dumps({"sha256": details["sha256"], "pages": pages}, ensure_ascii=False),
        encoding="utf-8",
    )
    return details, pages


def normalized(value):
    return re.sub(r"[\W_]+", "", unicodedata.normalize("NFKC", value).casefold())


def verify_locator(section, pdf, pages):
    page = section.get("page")
    if pdf != bool(page) or (page and not 1 <= page <= len(pages)):
        raise ValueError(f"Invalid locator for {section['id']}.")
    if not section.get("anchor"):
        raise ValueError(f"Missing locator anchor for {section['id']}.")
    content = pages[page - 1] if page else " ".join(pages)
    if normalized(section["anchor"]) not in normalized(content):
        raise ValueError(f"Anchor not found for {section['id']}.")


def publish(sources, acquired, sections, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, delete=False) as handle:
        temp = Path(handle.name)
    keys = set()
    texts = set()
    counts = set()
    try:
        with closing(sqlite3.connect(temp)) as db, db:
            db.execute("PRAGMA user_version=1")
            db.execute("""
                CREATE TABLE passages (
                   id TEXT PRIMARY KEY, doc_id TEXT, title TEXT, locator TEXT, page INTEGER,
                   topic TEXT, audience TEXT, note TEXT, ur TEXT, keywords TEXT
                )
            """)
            db.execute("CREATE TABLE sources (id TEXT PRIMARY KEY, metadata TEXT NOT NULL)")
            db.execute("""
                CREATE VIRTUAL TABLE lookup USING fts5(
                   id UNINDEXED, title, keywords, note, tokenize='unicode61 remove_diacritics 2'
                )
            """)
            source_lookup = {source["id"]: source for source in sources}
            for section in sections:
                doc_id = section["doc"]
                if doc_id not in acquired:
                    raise ValueError(f"Indexed source unavailable: {doc_id}")
                meta, pages = acquired[doc_id]
                check_url(meta["resolved_url"])
                verify_locator(section, meta["file"].endswith(".pdf"), pages)
                text_key = normalized(section["note"])
                if text_key in texts:
                    # Different reliable sources remain separately citable when their
                    # notes make distinct claims. Exact duplicate notes add no evidence.
                    continue
                if section["id"] in keys:
                    raise ValueError(f"Duplicate citation ID: {section['id']}")
                if doc_id not in counts:
                    doc = source_lookup[doc_id]
                    db.execute(
                        "INSERT INTO sources VALUES (?, ?)",
                        (
                            doc_id,
                            json.dumps(
                                {
                                    **doc,
                                    "url": meta["resolved_url"],
                                    "retrieved_at": meta["retrieved_at"],
                                    "sha256": meta["sha256"],
                                    "use": "original paraphrase",
                                }
                            ),
                        ),
                    )
                    counts.add(doc_id)
                keys.add(section["id"])
                texts.add(text_key)
                locator = section["locator"]
                db.execute(
                    "INSERT INTO passages VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (
                        section["id"],
                        doc_id,
                        section["title"],
                        locator,
                        section.get("page"),
                        section["topic"],
                        section.get("audience", "pk"),
                        section["note"],
                        section.get("ur"),
                        section["keywords"],
                    ),
                )
                db.execute(
                    "INSERT INTO lookup VALUES (?,?,?,?)",
                    (
                        section["id"],
                        section["title"],
                        section["keywords"],
                        section["note"],
                    ),
                )
            db.execute("INSERT INTO lookup(lookup) VALUES('optimize')")
        temp.replace(target)
    finally:
        temp.unlink(missing_ok=True)
    print(
        f"Indexed {len(keys)} verified notes from {len(counts)} sources, "
        f"{target.stat().st_size} bytes."
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=API / ".energy-guide")
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--acquire-only", action="store_true")
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    sources = json.loads(SOURCES.read_bytes())
    with ThreadPoolExecutor(max_workers=4) as pool:
        jobs = [(s, pool.submit(extract, s, args.cache, refresh=args.refresh)) for s in sources]
        acquired = {}
        for source, job in jobs:
            try:
                meta, pages = job.result()
                acquired[source["id"]] = (meta, pages)
                print(
                    f"{source['id']}: {meta['file']} / {len(pages)} blocks / "
                    f"{sum(bool(p) for p in pages)} nonempty",
                    flush=True,
                )
            except (
                ValueError,
                OSError,
                httpx.HTTPError,
                subprocess.SubprocessError,
                KeyError,
            ) as exc:
                print(f"{source['id']}: {exc}", flush=True)
    if args.acquire_only:
        return
    sections = json.loads((PACKAGE / "notes.json").read_bytes())
    publish(sources, acquired, sections, PACKAGE / "guide.fts")


if __name__ == "__main__":
    main()
