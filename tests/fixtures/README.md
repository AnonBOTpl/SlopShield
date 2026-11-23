# Test fixtures

- `text-pl.json`, `text-en.json` — synthetic, author-curated samples: 30 `human` and
  30 `ai` entries per language. They are not scraped text and not model output;
  they exist to pin the Layer 1 heuristics and are extensible by the owner.
  Schema: `{ "language": "pl" | "en", "samples": [{ "id", "label": "human" | "ai", "text" }] }`.
- `text-pl-holdout.json` — **sealed** measurement set of real Polish human texts,
  supplied by the owner and listed in `.gitignore`. Never open, read, grep, copy or
  tune against it. The only allowed access is `npm run test:holdout`, which prints
  aggregates only.
- `dom-dumps/` — gitignored raw DOM dumps from verification tasks; not used by tests.
