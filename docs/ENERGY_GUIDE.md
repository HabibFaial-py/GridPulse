# Energy Guide

Energy Guide answers general questions about Pakistani electricity bills, prosumer rules, consumer complaints, solar and storage. It runs independently of AI Copilot calculations.

## Corpus and updates

The 13 December 2026 snapshot includes 28 reviewed notes from 21 official sources. Nineteen are Pakistani regulatory or utility documents and pages. Two U.S. Department of Energy pages support general solar and storage explanations. The source manifest records official links and applicable dates. The index also records PDF pages or HTML sections, review status, retrieval timestamps and SHA-256 hashes. Source dates that could not be established are left unspecified.

The deployment package contains original summaries and evidence locators. It excludes source PDFs, HTML, images and OCR text. K-Electric restricts website reproduction. The packaged notes paraphrase the facts and direct readers to the original pages. [K-Electric terms](https://ke.com.pk/terms-and-conditions/) · [NEPRA legal index](https://nepra.org.pk/Legal.php)

From `services/api`, with the locked Python environment and existing web dependencies installed:

```powershell
uv run --locked python scripts/build_energy_guide.py
```

The offline builder downloads allowlisted HTTPS sources to the ignored `.energy-guide` directory on D:, validates size and format, extracts page text or HTML blocks, and verifies each reviewed note against an anchor in its cited page or section. It uses the existing PDF.js and Tesseract.js dependencies for scanned notices. It deduplicates text and writes the read-only SQLite index. Cached files are reused by default. Use `--refresh` for a new acquisition, then review source changes, updated dates and precedence before moving the review date. The application never builds the index at startup.

## Retrieval and Gemini

Local search translates common Urdu and Roman Urdu energy terms, then ranks matching notes using SQLite FTS5/BM25. It filters by topic, utility scope, date and publication status. Explicit archive queries show historical, proposed or superseded material. Current searches exclude those records. Questions about current rules abstain when the review is over 45 days old. Exact rates, account decisions and uncovered requests can return a referral or an abstention. Urdu summaries are available for common questions. Other citations can remain in English.

Public search accepts free text locally and never calls a provider. The account route accepts only a fixed question identifier and the evaluator's eligibility declaration. It reuses verified Supabase identity, evaluator allowlisting, the existing Gemini quota, and the shared concurrency guard. Gemini may order approved citation IDs. The server renders immutable source notes and requires every expected ID exactly once. Unknown IDs, omissions, quota failures and provider errors return the local result. Only fixed public questions and reviewed public notes enter the provider request. There is no account, household, bill or chat history retrieval in a provider turn.

The index is 96 KiB. A 20-request local HTTP sample gave 9.37 ms median and 16.27 ms p95. The shared API process peaked at 144.4 MiB RSS. The Python wheel included the index and manifests. The unchanged API rate limiter guards both POST routes. Hosted resource use and live Gemini remain unverified.

## Stabilization backlog

| Priority | Item |
| --- | --- |
| P0 | Assign a source reviewer to check new NEPRA and K-Electric notices before the review window expires. Recheck permission and attribution before publishing. |
| P1 | Verify live Gemini with an eligible test account, dedicated key and functioning quota RPC. Check hosted SQLite FTS5 and latency during the existing deployment review. |
| P1 | Review compound Roman Urdu questions and utility-specific wording. This version selects one main topic per search and offers English evidence when an Urdu note is unavailable. |
| P2 | Check citation presentation with longer source names, older smartphones and screen readers during visual stabilization. |

V2.5 closes major feature development. Carry the backlog into stabilization.
