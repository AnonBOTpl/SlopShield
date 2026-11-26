# Decisions

Append-only record of product and architecture decisions that constrain future work.
Evidence lives in `docs/FINDINGS.md`; chronology in `docs/DEVLOG.md`.

## 2026-11-25 — Remove Layer 2 (ONNX) entirely

**Context:** Phase 4 shipped local ONNX inference in the offscreen document: clearsnap vision (int8, 190 MB) and `tmr` text (q8, 120 MB), WebGPU with WASM fallback.

**Evidence at `threshold = 0.80`:**

- Text `tmr` flagged 5/5 dated Wikipedia talk paragraphs and 4/5 dated Hacker News comments as AI; clean article prose scored 0.0.
- Two replacement text detectors (`chatgpt-detector-roberta`, `roberta-base-openai-detector`) had 0/5 recall on AI fixtures (max 0.030).
- Vision `clearsnap` did not separate classes: AI 0.337–0.347 vs real 0.308–0.330.
- `ai-image-detection` and `distilled` showed no separation; `SMOGY` flagged 8/8 AI and 8/8 real.
- `Organika/sdxl-detector` caught 6/8 AI art but flagged 4/8 real photos (2/8 at 0.99), is 337 MB fp32, CC-BY-NC-3.0, with no int8 build.
- An earlier "6/8 AI, 0/8 real" Organika result was a benchmark artefact from multiple WebGPU sessions; a single-model rerun reproduced the false positives in the extension runtime.

**Decision:** Delete Layer 2 instead of keeping it opt-in. Hiding real human content is worse than missing slop, and an opt-in toggle would still ship a misleading detector. Layers 0 (AiSList) and 1 (metadata + PL/EN heuristics) remain.

**Consequences:** No model downloads, no Hugging Face hosts, no `unlimitedStorage`, no `wasm-unsafe-eval`. `dist/` ~121 KB, `node_modules` ~73 MB.

**Return conditions:** A candidate model may be reconsidered only if it shows **zero false positives on the sealed human holdout** and **meaningful recall (>= 60%) on an independent, sealed positive set** at a documented threshold. Any reimplementation starts from the `layer2-last-working` tag and must repeat the fault-injection pass (WebGPU fallback, timeout, cache after restart, no download on fresh install).

## 2026-11-26 — Product claim narrowed to blocklist + explicit slop patterns

**Decision:** README and the extension do not claim general AI-vs-human detection. The promise is: a curated blocklist (YouTube handles) plus explicit slop patterns (template phrases, emoji/bullet spam, text metadata, provenance markers). False confidence is worse than narrower scope.

**Consequences:** No accuracy claims in the UI; limitations documented in `README.md`.

## 2026-11-26 — Manual blocks are a local Layer 0

**Context:** AiSList covers YouTube handles only; X, Reddit and Facebook had no persistent account-level signal.

**Decision:** A `Mark as slop` action on a collapsed item stores a namespaced key (`x:@handle`, `reddit:u/author`, `facebook:<text-hash>`) in `manualBlocklist`. Future matches collapse as `manual:block` with score 1. Whitelist wins. Marks are local, never uploaded, and removable in options.

**Consequences:** Marking applies to future scans and to non-collapsed posts found by the rescan; already collapsed items stay collapsed. Facebook marks are weaker because only a text hash is available.

## 2026-11-26 — Open items pending owner decision

Recorded here so a future session does not silently pick a direction:

- Automatic image byte fetching on every candidate (0 AI/human hits in 124 live images) may be retired in favour of a manual "inspect this image" action.
- Facebook may become default-off/experimental or be removed.
- A sealed positive set of real AI slop must be collected by a separate session before any recall measurement; the human holdout stays untouched.
- The project license is still TBD; AiSList data stays CC BY-NC 4.0 with attribution.

## 2026-11-26 — KillSlop X list, not the unlicensed blockedforaireply data

**Context:** The owner may publish the extension on GitHub later. `blockedforaireply.com` has no data licence; the MIT userscript found on Greasy Fork covers script code only (see `FINDINGS.md`). KillSlop publishes its X export under CC BY-SA 4.0 with an explicit attribution string.

**Decision:** Ship the KillSlop X export (`export/x-accounts.json`) as an opt-out Layer 0 list for X. Fetch it in the background every 6 h, reject the payload when the `license` field is not `CC-BY-SA-4.0`, credit KillSlop in options and README, and never bundle the data. Skip `x:u:<id>` rows.

**Consequences:** No licence risk and share-alike is satisfied because nothing is redistributed. Coverage is small today: 29 accounts, 10 of them with a handle, so the list hides few replies. The unlicensed levelsio data is not used. The Sync path is source-agnostic: a larger CC-licensed list is a URL and parser change.

**Revisit if:** KillSlop publishes the merged levelsio/Clankwall rows in the export, or a larger CC0/CC BY-SA X list appears.
