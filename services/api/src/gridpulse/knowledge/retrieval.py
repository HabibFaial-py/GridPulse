"""Bounded local search over an immutable, reviewed citation index."""

import json
import re
import sqlite3
import unicodedata
from contextlib import closing
from dataclasses import dataclass
from datetime import date, timedelta
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

INDEX = Path(__file__).with_name("guide.fts")
REVIEWED = date(2026, 12, 13)
REVIEW_WINDOW = timedelta(days=45)
REGULATED = {"net", "legacy", "fees", "approval", "consumer", "tariff"}
ARCHIVED = ("historical", "superseded", "proposed")
OFFICIAL_DOMAINS = {
    "ke.com.pk",
    "www.ke.com.pk",
    "nepra.org.pk",
    "www.nepra.org.pk",
    "www.energy.gov",
}

Template = Literal["net_billing", "bill_complaint", "peak_off_peak", "solar_backup"]
TEMPLATES = {
    "net_billing": (
        "How does net billing differ for new and existing agreements?",
        ("net-billing", "saved-agreements"),
    ),
    "bill_complaint": (
        "How do I dispute an incorrect electricity bill?",
        ("complaint-first", "complaint-nepra"),
    ),
    "peak_off_peak": (
        "How do peak and off-peak units appear on a K-Electric bill?",
        ("tou-meter", "tariff-official"),
    ),
    "solar_backup": (
        "Will rooftop solar keep my home powered during an outage?",
        ("backup-islanding", "battery-basics"),
    ),
}
MAPPINGS = {
    "شکایت": "complaint",
    "بل غلط": "wrong bill complaint",
    "بجلی": "electricity",
    "بجلی بند": "outage",
    "نیٹ میٹرنگ": "net metering",
    "نیٹ بلنگ": "net billing",
    "پرانا معاہدہ": "old agreement",
    "بل": "bill",
    "قسط": "installment",
    "سولر": "solar",
    "بیٹری": "battery",
    "بیک اپ": "backup",
    "پیک": "peak",
    "آف پیک": "off peak",
    "لوڈ شیڈنگ": "load shedding",
    "فی یونٹ": "per unit",
    "تاریخ": "date",
    "ریٹ": "rate",
    "نیپرا": "nepra",
    "کے الیکٹرک": "k electric",
    "shikayat": "complaint",
    "shikayet": "complaint",
    "ghalat": "wrong",
    "ghalat aya": "wrong",
    "bill ghalat": "wrong bill complaint",
    "bijli band": "outage",
    "bijli": "electricity",
    "qist": "installment",
    "qistain": "installment",
    "qisten": "installment",
    "qisat": "installment",
    "puranay": "old",
    "purana": "old",
    "purane": "old",
    "muahida": "agreement",
    "moahida": "agreement",
    "kharab": "defective",
    "saheeh": "correct",
    "masla": "problem",
    "farq": "difference",
    "kitne baje": "what time",
    "kitnay bajay": "what time",
    "aaj": "today",
    "abhi": "currently",
    "loadshedding": "load shedding",
}
PHRASES = re.compile(
    r"(?<!\w)(?:" + "|".join(map(re.escape, sorted(MAPPINGS, key=len, reverse=True))) + r")(?!\w)"
)

TOPICS = [
    (
        "fees",
        r"(?:concurrence|prosumer|net billing|net metering|solar).*\bfee\b|"
        r"\bfee\b.*(?:concurrence|prosumer|net billing|net metering|solar)",
    ),
    (
        "legacy",
        r"(?:old|existing|pre existing|previous|2015|grandfather).{0,42}"
        r"(?:agreement|contract|net metering)|valid agreement|material modification",
    ),
    (
        "approval",
        r"concurrence|prosumer approv|25\s*kw|solar app(?:ly|lication)|"
        r"net billing app(?:ly|lication)|permission.{0,15}solar",
    ),
    (
        "consumer",
        r"installments?|instalments?|due date extension|extend.{0,15}due date|"
        r"defective meter|meter (?:defective|faulty|broken)|faulty meter|"
        r"consumer rights|written reasons",
    ),
    (
        "net",
        r"net\s+(?:metering|billing)|prosumer|(?:solar|grid|electricity).{0,18}exports?|"
        r"export (?:credit|rate|price)|buyback|bi directional|bidirectional",
    ),
    ("complaints", r"complaints?|disput(?:e|ing)|overbill|wrong bill|bill.{0,14}wrong|escalat"),
    ("load_shed", r"load shedding|maintenance schedule|feeder schedule"),
    (
        "tou",
        r"off peak|peak (?:units|hours?|times?|billing|rate|charges?)|time of use|\btou\b|\bpeak\b",
    ),
    ("tariff", r"tariff|per unit|price per kwh|rates?|\bqta\b|quarterly adjustment"),
    (
        "payments",
        r"duplicate bill|download.{0,18}bill|pay(?:ment)?\s+"
        r"(?:my |the |electricity )?bill|e billing",
    ),
    (
        "billing",
        r"fca|fuel (?:adjustment|charge)|tax(?:es)?|amount due|arrears|"
        r"electricity bill|billing|\bbill\b",
    ),
    ("battery", r"batter(?:y|ies)|backup|islanding|blackout|outage|grid fails"),
    ("solar", r"solar|photovoltaic|inverter"),
    ("efficiency", r"efficiency|energy sav|appliance usage|electricity use|consumption calculator"),
]
ARCHIVE_QUERY = re.compile(r"\b(archive|archived|historical|draft|superseded|repealed|formerly)\b")
NON_ENERGY = re.compile(
    r"\b(weather forecast|gas (?:bill|tariff)|water (?:bill|tariff)|internet bill|football|"
    r"stock price|petrol price|recipe|cryptocurrency)\b"
)
OTHER_UTILITY = re.compile(
    r"\b(lesco|iesco|mepco|fesco|hesco|sepco|qesco|pesco|gepco|tesco|hazeco)\b"
)
KE_UTILITY = re.compile(r"\b(k ?electric|kesc|ke|karachi)\b")
IDENTIFIER = re.compile(r"@|https?://|\d(?:[\s-]*\d){7,}")
ISO_DATE = re.compile(r"\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\b")
NEEDS_CURRENT = re.compile(
    r"(?:per unit|price per kwh|unit (?:rate|price)|current(?:ly)? .*?(?:rate|tariff|price)|"
    r"(?:todays?|latest|now) .*?(?:rate|tariff|price)|(?:rate|tariff|price) .*?(?:today|now)|"
    r"(?:export|buyback|buy back).{0,16}(?:rate|price)|"
    r"(?:peak|off peak).{0,14}(?:price|rate)|(?:what time|when|list|exact).{0,15}peak|"
    r"\bpeak hours\b(?: right now| today)?)"
)
PERSONAL_DECISION = re.compile(
    r"(?:am i eligible|does my (?:contract|agreement)|do i qualify|"
    r"will i retain|will i lose|can i keep my|calculate my|exact amount|"
    r"bill total for|my next bill|wire|wiring|circuit breaker size)"
)
STOP = set(
    (
        "a the i my of is as was it in to and or do for me can what how some with does are on at "
        "about please when this that where which will why hai he hain kia kya ka ke ki se aur "
        "per mein kaise kis mera meri"
    ).split()
)


@dataclass(frozen=True)
class Match:
    id: str
    title: str
    locator: str
    page: int | None
    note: str
    ur: str | None
    source: dict

    def citation(self):
        url = self.source["url"]
        parsed = urlsplit(url)
        if parsed.scheme != "https" or parsed.hostname not in OFFICIAL_DOMAINS or parsed.username:
            raise ValueError("Invalid citation URL.")
        return {
            "id": self.id,
            "title": self.source["title"],
            "publisher": self.source["publisher"],
            "section": self.locator,
            "page": self.page,
            "status": self.source["status"],
            "published": self.source["published"],
            "effective": self.source["effective"],
            "url": f"{url}#page={self.page}" if self.page else url,
            "note": self.note,
        }


@dataclass(frozen=True)
class Intent:
    text: str
    topic: str | None
    language: str
    utility: str
    archive: bool
    blocked: str | None


def classify(question):
    text = unicodedata.normalize("NFKC", question).casefold()
    is_urdu = bool(re.search(r"[\u0600-\u06ff]", text))
    text = "".join(
        str(unicodedata.decimal(c)) if c.isdecimal() else c
        for c in text
        if unicodedata.category(c) not in {"Mn", "Cf"}
    )
    text = re.sub(r"[^\w]+", " ", text).strip()
    text = PHRASES.sub(lambda match: MAPPINGS[match.group()], text)
    topic = next((label for label, pattern in TOPICS if re.search(pattern, text)), None)
    utility = "other" if OTHER_UTILITY.search(text) else "ke" if KE_UTILITY.search(text) else "any"
    archive = bool(ARCHIVE_QUERY.search(text))
    blocked = None
    if IDENTIFIER.search(ISO_DATE.sub("", unicodedata.normalize("NFKC", question))):
        blocked = "private"
    elif NON_ENERGY.search(text) or topic is None:
        blocked = "uncovered"
    elif not archive and (PERSONAL_DECISION.search(text) or NEEDS_CURRENT.search(text)):
        blocked = "applicability"
    return Intent(text, topic, "ur" if is_urdu else "en", utility, archive, blocked)


def connection():
    db = sqlite3.connect(INDEX.resolve().as_uri() + "?mode=ro&immutable=1", uri=True, timeout=0.2)
    db.row_factory = sqlite3.Row
    return db


def match(row):
    return Match(
        row["id"],
        row["title"],
        row["locator"],
        row["page"],
        row["note"],
        row["ur"],
        json.loads(row["metadata"]),
    )


@lru_cache(maxsize=16)
def approved_matches(template: Template):
    expected = TEMPLATES[template][1]
    with closing(connection()) as db:
        rows = db.execute(
            """
            SELECT passages.*, sources.metadata FROM passages
            JOIN sources ON sources.id = passages.doc_id WHERE passages.id IN (?, ?)
        """,
            expected,
        ).fetchall()
    found = {row["id"]: match(row) for row in rows}
    if set(found) != set(expected):
        raise ValueError("An approved template is missing a citation.")
    return tuple(found[key] for key in expected)


def retrieve(intent, on: date):
    if not intent.topic or intent.blocked in {"private", "uncovered"}:
        return []
    if intent.blocked == "applicability" and intent.topic in {"tariff", "tou"}:
        if intent.utility == "other":
            return []
        with closing(connection()) as db:
            row = db.execute("""
                SELECT passages.*, sources.metadata FROM passages JOIN sources
                ON sources.id = passages.doc_id WHERE passages.id = 'tariff-official'
            """).fetchone()
        return [match(row)] if row else []
    words = list(
        dict.fromkeys(
            word
            for word in re.findall(r"[^\W_]+", intent.text)
            if len(word) > 1 and word not in STOP
        )
    )[:18]
    if not words:
        return []
    fts = " OR ".join(f'"{word}"' for word in words)
    statuses = ARCHIVED if intent.archive else ("current", "amended", "guidance")
    with closing(connection()) as db:
        rows = db.execute(
            """
            SELECT passages.*, sources.metadata, bm25(lookup, 0, 4, 3, 1) AS rank
            FROM lookup JOIN passages ON passages.id = lookup.id
            JOIN sources ON sources.id = passages.doc_id
            WHERE lookup MATCH ? AND passages.topic = ?
            AND (? != 'other' OR passages.audience != 'ke')
            AND json_extract(sources.metadata,'$.status') IN (?, ?, ?)
            AND COALESCE(json_extract(sources.metadata,'$.effective'), '0001-01-01') <= ?
            AND COALESCE(json_extract(sources.metadata,'$.published'), '0001-01-01') <= ?
            ORDER BY rank, passages.id LIMIT 4
        """,
            (
                fts,
                intent.topic,
                intent.utility,
                *statuses,
                on.isoformat(),
                on.isoformat(),
            ),
        ).fetchall()
    return [match(row) for row in rows]


MESSAGES = {
    "en": {
        "private": "Leave out account numbers, links and contact details. Ask a general question.",
        "uncovered": "I couldn’t find enough evidence in the reviewed collection to answer that.",
        "applicability": (
            "I can’t verify an exact rate, time band or account-specific decision from this index. "
            "Check the official notification and the applicable tariff or agreement."
        ),
        "stale": (
            "This collection is too old to confirm what applies today. "
            "Check the linked official sources for newer notices."
        ),
    },
    "ur": {
        "private": (
            "اکاؤنٹ نمبر، لنکس یا رابطے کی معلومات ہٹا کر توانائی کے بارے میں عمومی سوال پوچھیں۔"
        ),
        "uncovered": "اس سوال کے لیے جانچے گئے ذرائع میں کافی معلومات نہیں ملیں۔",
        "applicability": (
            "اس ذخیرے سے درست ریٹ، وقت یا انفرادی معاملے کی تصدیق نہیں ہو سکتی۔ "
            "متعلقہ سرکاری نوٹیفکیشن اور معاہدہ دیکھیں۔"
        ),
        "stale": (
            "یہ ذرائع موجودہ قواعد کی تصدیق کے لیے کافی تازہ نہیں۔ "
            "نئے نوٹیفکیشن کے لیے سرکاری ذرائع دیکھیں۔"
        ),
    },
}


def answer(*, question=None, template=None, on: date):
    if template:
        question = TEMPLATES[template][0]
    intent = classify(question)
    if template:
        passages = list(approved_matches(template))
        intent = Intent(intent.text, intent.topic, "en", "any", False, None)
    else:
        passages = retrieve(intent, on)
    expired = on > REVIEWED + REVIEW_WINDOW
    regulated = intent.topic in REGULATED or any(
        row.source["status"] in {"current", "amended"} for row in passages
    )
    reason = intent.blocked or ("stale" if expired and regulated and not intent.archive else None)
    if not passages and reason is None:
        reason = "uncovered"
    citations = [passage.citation() for passage in passages]
    return {
        "mode": "abstained" if reason else "retrieval",
        "language": intent.language,
        "reviewed_on": str(REVIEWED),
        "archive": intent.archive,
        "message": MESSAGES[intent.language][reason] if reason else None,
        "answer": []
        if reason
        else [
            {
                "citation_id": p.id,
                "text": p.ur if intent.language == "ur" and p.ur else p.note,
                "language": "ur" if intent.language == "ur" and p.ur else "en",
            }
            for p in passages
        ],
        "citations": citations,
    }


def apply_selection(result, selected):
    """A provider can order sourced sentences only. It cannot supply answer prose."""
    by_id = {part["citation_id"]: part for part in result["answer"]}
    if (
        not isinstance(selected, list)
        or len(selected) != len(by_id)
        or any(not isinstance(key, str) for key in selected)
        or set(selected) != by_id.keys()
    ):
        return result
    return {**result, "mode": "gemini", "answer": [by_id[key] for key in selected]}
