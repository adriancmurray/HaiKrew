/** A model the decider bench can call: its provider, price per million input tokens, and how to reach it. */
export type ModelSpec = {
  provider: "systemone" | "workers-ai";
  price_per_m: number;
  url?: string;
  key_env?: string;
  id?: string;
};

/** The models under test, keyed by the name used in runs and reports. */
export const MODELS: Record<string, ModelSpec> = {
  "jev-1.14.0": { provider: "systemone", url: "https://api.typesafe.ai", key_env: "TYPESAFE_API_KEY", price_per_m: 0.042 },
  "jev-1.13.0": { provider: "systemone", url: "https://api.typesafe.ai", key_env: "TYPESAFE_API_KEY", price_per_m: 0.042 },
  "clef-flash": { provider: "workers-ai", id: "@cf/cloudflare/clef-flash", price_per_m: 0.038 },
  "clef-omni": { provider: "workers-ai", id: "@cf/cloudflare/clef-omni", price_per_m: 0.15 },
  "clef": { provider: "workers-ai", id: "@cf/cloudflare/clef", price_per_m: 0.24 },
};

/** How each decider question is read: `choice` picks an option, `score` picks a level 0-3, `noul` is yes or no. */
export const QUESTION_KINDS = {
  model: "choice",
  effort: "score",
  needs_review: "noul",
  size: "score",
  terminal_heavy: "noul",
  has_tests: "noul",
  spec_clarity: "score",
} as const;

/** A decider question id. */
export type QuestionId = keyof typeof QUESTION_KINDS;
