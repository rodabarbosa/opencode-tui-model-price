import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPricingMatrixFromOpenCode,
  formatModelCapabilities,
  lookupModelPrice,
} from "../src/pricing.ts";

test("formatModelCapabilities lists non-text inputs, reasoning and tools", () => {
  assert.equal(
    formatModelCapabilities({
      inputModalities: ["text", "image", "pdf"],
      outputModalities: ["text"],
      attachment: true,
      reasoning: true,
      toolCall: true,
    }),
    "Image · PDF · Reasoning · Tool calling",
  );
});

test("formatModelCapabilities falls back to Files/Text only/N/A", () => {
  assert.equal(
    formatModelCapabilities({ inputModalities: ["text"], attachment: true }),
    "Files",
  );
  assert.equal(formatModelCapabilities({ inputModalities: ["text"] }), "Text only");
  assert.equal(formatModelCapabilities({}), "N/A");
  assert.equal(formatModelCapabilities(undefined), "N/A");
});

test("formatModelCapabilities marks non-text outputs", () => {
  assert.equal(
    formatModelCapabilities({
      inputModalities: ["text"],
      outputModalities: ["text", "image"],
    }),
    "Image output",
  );
});

test("buildPricingMatrixFromOpenCode prefers native capabilities, falls back to external", () => {
  const external = {
    "vendor/native": {
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0,
      cacheWritePerMillion: 0,
      inputModalities: ["text", "audio"],
      reasoning: false,
      toolCall: true,
    },
  };
  const matrix = buildPricingMatrixFromOpenCode(
    [
      {
        id: "vendor/native",
        providerID: "vendor",
        modalities: { input: ["text", "image"], output: ["text"] },
        attachment: true,
        reasoning: true,
      },
    ],
    external,
  );
  const detail = matrix["vendor/native"];
  assert.deepEqual(detail.inputModalities, ["text", "image"]);
  assert.equal(detail.attachment, true);
  assert.equal(detail.reasoning, true);
  // Absent natively: kept from models.dev.
  assert.equal(detail.toolCall, true);
});

test("lookupModelPrice fills matrix capabilities from the catalog model itself", () => {
  // Matrix cached before capabilities were recorded has none; the model
  // object from the live catalog still carries them.
  const stale = {
    "vendor/model": {
      inputPerMillion: 1,
      outputPerMillion: 2,
      cacheReadPerMillion: 0,
      cacheWritePerMillion: 0,
      source: "models.dev",
    },
  };
  const price = lookupModelPrice(
    {
      id: "vendor/model",
      modalities: { input: ["text", "pdf"], output: ["text"] },
      reasoning: true,
      tool_call: true,
    },
    stale,
  );
  assert.deepEqual(price.inputModalities, ["text", "pdf"]);
  assert.equal(price.reasoning, true);
  assert.equal(price.toolCall, true);
  assert.equal(formatModelCapabilities(price), "PDF · Reasoning · Tool calling");
});

test("lookupModelPrice fallback carries catalog capabilities without a matrix entry", () => {
  const price = lookupModelPrice({
    id: "vendor/unknown",
    modalities: { input: ["text", "video"], output: ["text"] },
    structured_output: true,
  });
  assert.deepEqual(price.inputModalities, ["text", "video"]);
  assert.equal(price.structuredOutput, true);
});
