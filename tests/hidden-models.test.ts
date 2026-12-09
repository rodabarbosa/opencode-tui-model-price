import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hiddenKeyOf,
  isHiddenModel,
  mergeHiddenModels,
  unionModels,
} from "../src/model-selection.ts";
import { parseCatalogModels, parseHiddenRefs } from "../src/rpc.ts";

test("hiddenKeyOf is lowercase and provider-scoped", () => {
  assert.equal(hiddenKeyOf({ providerID: "OpenAI", modelID: "GPT-6" }), "openai/gpt-6");
  assert.equal(hiddenKeyOf({ providerID: "openai" }), "openai/");
});

test("isHiddenModel matches the persisted catalog id, not the provider-facing id", () => {
  const keys = new Set([hiddenKeyOf({ providerID: "openai", modelID: "openai/coding-default" })]);
  assert.equal(
    isHiddenModel(
      { providerID: "openai", id: "openai/coding-default", modelID: "gpt-6.1-sol" },
      keys,
    ),
    true,
  );
  assert.equal(
    isHiddenModel({ providerID: "openai", id: "gpt-6.1-sol", modelID: "gpt-6.1-sol" }, keys),
    false,
  );
});

test("mergeHiddenModels appends hidden models missing from the catalog", () => {
  const catalog = [
    { providerID: "openai", id: "gpt-6", name: "GPT-6" },
    { providerID: "openai", id: "hidden-live", name: "Hidden but listed" },
  ];
  const hidden = [
    { providerID: "openai", modelID: "hidden-live", name: "Hidden but listed" },
    { providerID: "anthropic", modelID: "claude-hidden", name: "Claude Hidden" },
  ];
  const merged = mergeHiddenModels(catalog, hidden);

  assert.equal(merged.length, 3);
  assert.deepEqual(merged[2], {
    providerID: "anthropic",
    id: "claude-hidden",
    modelID: "claude-hidden",
    name: "Claude Hidden",
  });
});

test("unionModels never drops base models when the extra source is empty", () => {
  const local = [
    { providerID: "openai", id: "gpt-6", name: "GPT-6" },
    { providerID: "anthropic", id: "claude-1", name: "Claude 1" },
  ];
  assert.deepEqual(unionModels(local, []), local);
  assert.deepEqual(unionModels([], local), local);
});

test("unionModels appends missing hidden rows and keeps the first occurrence", () => {
  const local = [{ providerID: "OpenAI", id: "gpt-6", name: "GPT-6 local" }];
  const extra = [
    { providerID: "openai", modelID: "gpt-6", name: "GPT-6 catalog" },
    { providerID: "anthropic", id: "claude-hidden", name: "Claude Hidden" },
    { providerID: "anthropic", id: "claude-hidden", name: "Duplicate" },
  ];
  const merged = unionModels(local, extra);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].name, "GPT-6 local");
  assert.deepEqual(merged[1], {
    providerID: "anthropic",
    id: "claude-hidden",
    name: "Claude Hidden",
  });
});

test("parseHiddenRefs normalizes storage and RPC payloads", () => {
  const refs = parseHiddenRefs({
    hidden: [
      { providerID: "openai", modelID: "gpt-6", name: "GPT-6" },
      { providerID: "google", modelID: "gemini" },
      { providerID: "broken" },
      null,
    ],
  });
  assert.deepEqual(refs, [
    { providerID: "openai", modelID: "gpt-6", name: "GPT-6" },
    { providerID: "google", modelID: "gemini", name: "gemini" },
  ]);
  assert.deepEqual(parseHiddenRefs(undefined), []);
});

test("parseCatalogModels keeps disabled and hidden rows from the full catalog", () => {
  const rows = parseCatalogModels({
    models: [
      {
        providerID: "openai",
        modelID: "openai/gpt-6",
        name: "GPT-6",
        enabled: true,
        hidden: false,
        type: "chat",
      },
      {
        providerID: "anthropic",
        modelID: "anthropic/claude-hidden",
        name: "Claude Hidden",
        enabled: false,
        hidden: true,
      },
      { providerID: "google", modelID: "gemini" },
      { providerID: "broken" },
    ],
  });

  assert.deepEqual(rows, [
    {
      providerID: "openai",
      modelID: "openai/gpt-6",
      name: "GPT-6",
      enabled: true,
      hidden: false,
      type: "chat",
    },
    {
      providerID: "anthropic",
      modelID: "anthropic/claude-hidden",
      name: "Claude Hidden",
      enabled: false,
      hidden: true,
      type: undefined,
    },
    {
      providerID: "google",
      modelID: "gemini",
      name: "gemini",
      enabled: true,
      hidden: false,
      type: undefined,
    },
  ]);
  assert.deepEqual(parseCatalogModels(undefined), []);
});
