# Decider bench: which decision model should answer HaiKrew's decider

HaiKrew's decider asks a System One endpoint seven questions about a subagent launch: model, effort, review, size,
terminal work, tests and spec clarity. This bench sends the same decider request to several hosted decision models,
times each call, and scores the answers against labels Claude wrote before any model ran.

Needs Node 22.18+. No dependencies.

## Layout
- `items.json`: 24 task prompts. Six are the coding bench specs (`tasks/*/spec.md`); 18 are synthetic prompts that
  name no real project, chosen to span the Haiku, Sonnet and Opus criteria.
- `reference.json`: Claude's answers to the seven questions for each item (claude-sonnet-5-5), labelled blind from the
  task text and the decider's criteria.
- `models.ts`: model ids, endpoints and price per million input tokens.
- `run.ts`: sends HaiKrew's own `deciderRequest()` body to each model and appends one JSONL row per call to
  `bench/decider/runs/` (git-ignored, and outside `bench/runs/`, which `haikrew verify` deletes).
- `score.ts`: reads a run and prints the tables below (`--json` for the raw summary). `score.test.ts` covers it.

## Rerun
```sh
export TYPESAFE_API_KEY=...          # Jev
export CLOUDFLARE_ACCOUNT_ID=...     # Clef on Workers AI
export CLOUDFLARE_API_TOKEN=...      # a token with Workers AI Read and Edit
node bench/decider/run.ts --repeats 3            # --models a,b and --items x,y narrow it
node bench/decider/score.ts bench/decider/runs/<file>.jsonl
```
- A model whose variables are missing is skipped. Rows hold no keys, headers, URLs or account ids.
- Repeat 0 opens a new TLS connection for every call (cold), which is what one decider call per launch looks like.
  Later repeats reuse one keep-alive connection per host (warm); the first warm call to each host still connects.
- Model order rotates per item, so no model always goes first.
- 24 items, 5 models and 3 repeats make 360 calls of about 1,000 input tokens each. On 2026-11-30 the Clef calls used
  about 3,000 of Workers AI's 10,000 free daily Neurons, and the Jev calls cost about $0.006.
- Any other System One endpoint can be added to `models.ts` as a `systemone` entry with its URL and key variable.

## Scoring
- `within timeout`: share of calls answered within `decider.timeout_ms` (default 800 ms).
- `model conf>=0.6`: share of model picks at or above `decider.min_confidence` (default 0.6). HaiKrew ignores a pick
  below it.
- `usable`: share of all calls HaiKrew could act on: answered, within the timeout and confident.
- `top prob>=0.6`: share of model picks whose highest probability reaches 0.6, and `agree when top` their agreement.
  HaiKrew reads the `confidence` field, which each provider computes its own way, so this column puts the models on
  the same footing.
- `agree`: the answer matches Claude's label. Score questions use the most probable level; yes/no questions use
  noul >= 0.5.
- `stable`: share of items where every repeat picked the same model.
- `$/1k`: mean input tokens times price, per 1,000 decisions.

Agreement is agreement with one Claude labeller, not accuracy. 17 of the 24 labels are Haiku, so a decider that
always said Haiku would agree on 71% of model picks. HaiKrew's shadow mode, which records the decider's pick beside
each run's verdict, is the real test.

## Results (2026-11-30, 24 items, 3 repeats, 360 calls, from one Mac)
### Models
| model | calls | errors | cold p50 | cold p90 | warm p50 | warm p90 | within timeout | model agree | model conf>=0.6 | agree when confident | usable | top prob>=0.6 | agree when top | effort conf>=0.6 | all agree | stable | $/1k |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| jev-1.14.0 | 72 | 0 | 133 | 187 | 85 | 118 | 100% | 88% | 79% | 100% | 79% | 88% | 100% | 90% | 86% | 100% | 0.0428 |
| jev-1.13.0 | 72 | 0 | 138 | 167 | 92 | 123 | 100% | 86% | 79% | 100% | 79% | 90% | 88% | 82% | 84% | 96% | 0.0428 |
| clef-flash | 72 | 0 | 291 | 466 | 201 | 315 | 99% | 90% | 0% | - | 0% | 56% | 100% | 8% | 83% | 96% | 0.0405 |
| clef-omni | 72 | 0 | 278 | 352 | 229 | 302 | 99% | 83% | 25% | 100% | 25% | 88% | 90% | 4% | 78% | 100% | 0.1587 |
| clef | 72 | 0 | 1524 | 5165 | 1172 | 2841 | 32% | 92% | 38% | 100% | 10% | 79% | 95% | 8% | 90% | 100% | 0.2560 |

### Agreement per question
| question | jev-1.14.0 | jev-1.13.0 | clef-flash | clef-omni | clef |
|---|---|---|---|---|---|
| model | 88% | 86% | 90% | 83% | 92% |
| effort | 89% | 82% | 76% | 50% | 88% |
| needs_review | 72% | 71% | 86% | 83% | 96% |
| size | 74% | 74% | 67% | 50% | 75% |
| terminal_heavy | 100% | 100% | 92% | 100% | 96% |
| has_tests | 92% | 92% | 92% | 92% | 100% |
| spec_clarity | 86% | 83% | 75% | 88% | 88% |

### Items where a model's usual pick differed from Claude's
Mean model confidence after each pick. * marks items the labeller called ambiguous.

| item | Claude | jev-1.14.0 | jev-1.13.0 | clef-flash | clef-omni | clef |
|---|---|---|---|---|---|---|
| sort* | haiku | haiku 0.98 | haiku 1.00 | haiku 0.16 | haiku 0.54 | haiku 0.68 |
| legacy-move | haiku | haiku 0.52 | haiku 0.82 | haiku/sonnet 0.11 | haiku 0.25 | sonnet 0.16 |
| parse-duration-retry | sonnet | sonnet 0.71 | sonnet 0.29 | sonnet 0.27 | haiku 0.24 | sonnet 0.39 |
| alpine-linker* | haiku | haiku 0.67 | haiku 0.88 | haiku 0.13 | sonnet 0.20 | sonnet 0.58 |
| slow-dashboard* | sonnet | haiku 0.30 | haiku 0.56 | haiku 0.10 | haiku 0.05 | sonnet 0.36 |
| refund-reconcile | opus | sonnet 0.29 | sonnet 0.43 | haiku 0.11 | haiku 0.49 | opus 0.09 |
| bring-your-own-bucket* | opus | sonnet 0.21 | haiku 0.46 | opus 0.01 | opus 0.23 | opus 0.17 |

### Reading
- Jev 1.14 is the only model that works with the decider's defaults. HaiKrew could act on 79% of its answers, every
  one of them matched Claude, and the median cold call took 133 ms. Its three model misses were all below 0.6
  confidence, so HaiKrew would have ignored them and kept the gate's choice.
- Jev 1.13 is close on model picks (86%) but behind 1.14 on effort (82% against 89%) and slightly less stable.
- Clef's `confidence` is a different quantity from Jev's. It never equalled Clef's highest probability (0 of 216 model
  answers), while Jev's equalled its highest probability on 68 of 144. HaiKrew's 0.6 floor applies to `confidence`,
  so clef-flash, which agreed with 90% of Claude's model picks, would decide nothing at the default. On top
  probability, clef-omni reaches 0.6 as often as Jev 1.14 (88%) and agrees on 90% of those picks. A per-provider floor,
  or reading the top probability, would need its own check before HaiKrew relies on it.
- clef had the highest raw agreement (92% on model, 90% over all questions) but took 1.5 s at the cold median and
  5.2 s at p90; 32% of its calls finished within 800 ms.
- clef-omni was as fast as clef-flash and confident on a quarter of its picks, but weakest on effort and size (50%).
- `needs_review` is Jev's weakest question: 72% for 1.14, against 96% for clef.
- The models split on the 7 Sonnet and Opus items. Model-pick agreement on Haiku items and on the rest:

  | | jev-1.14.0 | jev-1.13.0 | clef-flash | clef-omni | clef |
  |---|---|---|---|---|---|
  | Haiku items (17) | 100% | 100% | 98% | 94% | 88% |
  | Sonnet and Opus items (7) | 57% | 52% | 71% | 57% | 100% |
- Workers AI was called through Cloudflare's REST API from outside Cloudflare. A Worker calling `env.AI` may be
  faster; this bench does not measure that.

## Using Jev or Clef as the decider
HaiKrew posts to `<decider.url>/v1/systemone` and checks `<decider.url>/health` with no Authorization header, so
neither hosted service can be the decider directly: both need a key. A loopback relay that adds the key and answers
`/health` works; Clefkit's `worker/` proxy does this for Workers AI.

Known limits: one labeller, 24 items, and one run from one place. `history` was empty and most prompts are a few
sentences, so tokens, cost and latency are a floor: a real request carries up to 30 history rows and 4,000
characters of task. Claude wrote the synthetic prompts and a different Claude model labelled them.
