import assert from "node:assert/strict";
import { test } from "node:test";
import { fuzzyMatch } from "../src/fuzzy-match.ts";

test("fuzzyMatch matches a single word as a prefix", () => {
  assert.ok(fuzzyMatch("nemotron", "openrouter nemotron"));
  assert.ok(fuzzyMatch("openrou", "openrouter nemotron"));
});

test("fuzzyMatch is order-independent across words", () => {
  assert.ok(fuzzyMatch("openrou nemo", "openrouter nemotron"));
  assert.ok(fuzzyMatch("nemo openrou", "openrouter nemotron"));
});

test("fuzzyMatch does not match concatenated words without spaces", () => {
  assert.ok(!fuzzyMatch("openrounemo", "openrouter nemotron"));
});

test("fuzzyMatch matches provider name", () => {
  assert.ok(fuzzyMatch("openrouter", "openrouter nemotron"));
  assert.ok(fuzzyMatch("openai", "openai gpt-6"));
});

test("fuzzyMatch matches model name", () => {
  assert.ok(fuzzyMatch("nemotron", "openrouter nemotron"));
  assert.ok(fuzzyMatch("gpt-6", "openai gpt-6"));
});

test("fuzzyMatch matches multiple words across provider and model", () => {
  assert.ok(fuzzyMatch("openai gpt", "openai gpt-6"));
  assert.ok(fuzzyMatch("gpt openai", "openai gpt-6"));
});

test("fuzzyMatch returns false when a query word matches nothing", () => {
  assert.ok(!fuzzyMatch("openrouter claude", "openrouter nemotron"));
  assert.ok(!fuzzyMatch("anthropic", "openrouter nemotron"));
});

test("fuzzyMatch with empty query matches everything", () => {
  assert.ok(fuzzyMatch("", "openrouter nemotron"));
  assert.ok(fuzzyMatch("   ", "openrouter nemotron"));
});

test("fuzzyMatch is case-insensitive", () => {
  assert.ok(fuzzyMatch("OPENROUTER", "openrouter nemotron"));
  assert.ok(fuzzyMatch("Nemotron", "openrouter nemotron"));
});

test("fuzzyMatch handles single-character query words", () => {
  assert.ok(fuzzyMatch("n", "openrouter nemotron"));
  assert.ok(!fuzzyMatch("z", "openrouter nemotron"));
});

test("fuzzyMatch handles multiple spaces between words", () => {
  assert.ok(fuzzyMatch("openrou   nemo", "openrouter nemotron"));
});
