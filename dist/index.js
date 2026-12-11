// @bun
// src/index.ts
import { Plugin } from "@opencode/plugin";

// src/model-selection.ts
function hiddenKeyOf(ref) {
  return `${ref.providerID ?? ""}/${ref.modelID ?? ""}`.toLowerCase();
}
function isHiddenModel(model, hiddenKeys) {
  return hiddenKeys.has(hiddenKeyOf({ providerID: model.providerID, modelID: model.id || model.modelID }));
}
function mergeHiddenModels(models, hiddenRefs) {
  const known = new Set(models.map((m) => hiddenKeyOf({ providerID: m.providerID, modelID: m.id || m.modelID })));
  const merged = [...models];
  for (const ref of hiddenRefs) {
    const key = hiddenKeyOf(ref);
    if (known.has(key))
      continue;
    known.add(key);
    merged.push({
      providerID: ref.providerID,
      id: ref.modelID,
      modelID: ref.modelID,
      name: ref.name
    });
  }
  return merged;
}
function unionModels(base, extra) {
  const merged = [...base];
  const known = new Set(base.map((m) => hiddenKeyOf({ providerID: m.providerID, modelID: m.id || m.modelID })));
  for (const model of extra) {
    const key = hiddenKeyOf({ providerID: model.providerID, modelID: model.id || model.modelID });
    if (known.has(key))
      continue;
    known.add(key);
    merged.push(model);
  }
  return merged;
}
function resolveActiveSessionID(route) {
  if (!route || route.type !== "session")
    return;
  const sessionID = route.sessionID;
  if (typeof sessionID !== "string")
    return;
  const trimmed = sessionID.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
function toModelTarget(model) {
  const providerID = typeof model?.providerID === "string" ? model.providerID.trim() : "";
  const catalogModelID = typeof model?.id === "string" ? model.id.trim() : "";
  const providerModelID = typeof model?.modelID === "string" ? model.modelID.trim() : "";
  const modelID = catalogModelID || providerModelID;
  if (!providerID)
    throw new Error("The selected model has no provider ID.");
  if (!modelID)
    throw new Error("The selected model has no model ID.");
  return { providerID, modelID };
}
function isSameModel(selection, target) {
  if (!selection)
    return false;
  return selection.providerID === target.providerID && selection.modelID === target.modelID;
}
function matchesModelRef(ref, target) {
  if (!ref)
    return false;
  return ref.providerID === target.providerID && ref.id === target.modelID;
}
function describeModelRef(ref) {
  if (!ref || !ref.providerID || !ref.id)
    return "unknown";
  return `${ref.providerID}/${ref.id}`;
}
function errorMessage(error) {
  if (error instanceof Error && error.message)
    return error.message;
  if (typeof error === "string" && error.length > 0)
    return error;
  return "Unknown error";
}

// src/rpc.ts
function stdSchema(validator) {
  return {
    "~standard": {
      version: 1,
      vendor: "model-pricing",
      validate: (value) => {
        const issue = validator ? validator(value) : null;
        return issue ? { issues: [{ message: issue }] } : { value };
      }
    }
  };
}
var hiddenStateSchema = stdSchema((value) => {
  if (!value || typeof value !== "object")
    return "Expected an object with hidden models";
  const hidden = value.hidden;
  if (!Array.isArray(hidden))
    return "Expected hidden to be an array";
  for (const ref of hidden) {
    if (!ref || typeof ref !== "object")
      return "Invalid hidden model reference";
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") {
      return "Invalid hidden model reference";
    }
  }
  return null;
});
var catalogStateSchema = stdSchema((value) => {
  if (!value || typeof value !== "object")
    return "Expected an object with catalog models";
  const models = value.models;
  if (!Array.isArray(models))
    return "Expected models to be an array";
  for (const ref of models) {
    if (!ref || typeof ref !== "object")
      return "Invalid catalog model reference";
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") {
      return "Invalid catalog model reference";
    }
  }
  return null;
});
var hideRefSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    modelID: { type: "string" },
    name: { type: "string" }
  },
  required: ["providerID", "modelID", "name"],
  additionalProperties: false
};
var hideStateJsonSchema = {
  type: "object",
  properties: {
    models: { type: "array", items: hideRefSchema },
    hidden: { type: "array", items: hideRefSchema }
  },
  required: ["models", "hidden"],
  additionalProperties: false
};
var HideModelBridge = {
  id: "hide-model",
  events: {
    changed: { schema: hideStateJsonSchema }
  },
  methods: {
    list: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: hideStateJsonSchema
    },
    set: {
      input: {
        type: "object",
        properties: { hidden: { type: "array", items: hideRefSchema } },
        required: ["hidden"],
        additionalProperties: false
      },
      output: hideStateJsonSchema
    }
  }
};
var ModelPricingRpc = {
  id: "model-pricing",
  events: {
    updated: {
      schema: stdSchema()
    },
    hiddenChanged: {
      schema: hiddenStateSchema
    }
  },
  methods: {
    getPrices: {
      input: stdSchema(),
      output: stdSchema()
    },
    forceRefresh: {
      input: stdSchema(),
      output: stdSchema()
    },
    listHidden: {
      input: stdSchema(),
      output: hiddenStateSchema
    },
    listCatalog: {
      input: stdSchema(),
      output: catalogStateSchema
    },
    setHidden: {
      input: hiddenStateSchema,
      output: hiddenStateSchema
    }
  }
};
function parseHiddenRefs(value) {
  const source = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray(value.hidden) ? value.hidden : [];
  const refs = [];
  for (const candidate of source) {
    if (!candidate || typeof candidate !== "object")
      continue;
    const ref = candidate;
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string")
      continue;
    refs.push({
      providerID: ref.providerID,
      modelID: ref.modelID,
      name: typeof ref.name === "string" ? ref.name : ref.modelID
    });
  }
  return refs;
}
function parseCatalogModels(value) {
  const source = Array.isArray(value) ? value : value && typeof value === "object" && Array.isArray(value.models) ? value.models : [];
  const refs = [];
  for (const candidate of source) {
    if (!candidate || typeof candidate !== "object")
      continue;
    const ref = candidate;
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string")
      continue;
    refs.push({
      providerID: ref.providerID,
      modelID: ref.modelID,
      name: typeof ref.name === "string" ? ref.name : ref.modelID,
      enabled: ref.enabled !== false,
      hidden: ref.hidden === true,
      type: typeof ref.type === "string" ? ref.type : undefined
    });
  }
  return refs;
}

// src/pricing.ts
var MODELS_DEV_URL = "https://models.dev/api.json";
var stringArray = (value) => Array.isArray(value) && value.every((item) => typeof item === "string") ? value : undefined;
function extractCapabilities(source) {
  const capabilities = {};
  const input = stringArray(source?.modalities?.input) ?? stringArray(source?.inputModalities);
  const output = stringArray(source?.modalities?.output) ?? stringArray(source?.outputModalities);
  if (input)
    capabilities.inputModalities = input;
  if (output)
    capabilities.outputModalities = output;
  if (typeof source?.attachment === "boolean")
    capabilities.attachment = source.attachment;
  if (typeof source?.reasoning === "boolean")
    capabilities.reasoning = source.reasoning;
  const toolCall = typeof source?.toolCall === "boolean" ? source.toolCall : source?.tool_call;
  if (typeof toolCall === "boolean")
    capabilities.toolCall = toolCall;
  const structuredOutput = typeof source?.structuredOutput === "boolean" ? source.structuredOutput : source?.structured_output;
  if (typeof structuredOutput === "boolean")
    capabilities.structuredOutput = structuredOutput;
  return capabilities;
}
async function fetchExternalPricing() {
  const result = {};
  try {
    const res = await fetch(MODELS_DEV_URL);
    if (!res.ok) {
      console.warn(`[model-pricing] Failed to fetch from ${MODELS_DEV_URL}: HTTP ${res.status}`);
      return result;
    }
    const data = await res.json();
    const now = new Date().toISOString();
    for (const [providerId, providerData] of Object.entries(data)) {
      if (!providerData || typeof providerData !== "object")
        continue;
      const modelsMap = providerData.models;
      if (!modelsMap || typeof modelsMap !== "object")
        continue;
      for (const [rawModelId, modelInfo] of Object.entries(modelsMap)) {
        if (!modelInfo || typeof modelInfo !== "object")
          continue;
        const cost = modelInfo.cost;
        if (!cost)
          continue;
        const detail = {
          name: modelInfo.name || rawModelId,
          providerID: providerId,
          inputPerMillion: cost.input ?? 0,
          outputPerMillion: cost.output ?? 0,
          cacheReadPerMillion: cost.cache_read ?? 0,
          cacheWritePerMillion: cost.cache_write ?? 0,
          contextLimit: modelInfo.limit?.context,
          outputLimit: modelInfo.limit?.output,
          ...extractCapabilities(modelInfo),
          source: "models.dev",
          updatedAt: now
        };
        result[`${providerId}/${rawModelId}`.toLowerCase()] = detail;
        result[rawModelId.toLowerCase()] = detail;
        if (modelInfo.id) {
          result[`${providerId}/${modelInfo.id}`.toLowerCase()] = detail;
          result[modelInfo.id.toLowerCase()] = detail;
        }
      }
    }
  } catch (error) {
    console.error("[model-pricing] Error fetching external prices:", error);
  }
  return result;
}
function buildPricingMatrixFromOpenCode(opencodeModels, externalPricing = {}) {
  const matrix = { ...externalPricing };
  const now = new Date().toISOString();
  const list = Array.isArray(opencodeModels) ? opencodeModels : Array.isArray(opencodeModels?.data) ? opencodeModels.data : [];
  for (const m of list) {
    const fullId = (m.id || "").toLowerCase();
    const shortId = (m.modelID || fullId.split("/")[1] || fullId).toLowerCase();
    let nativeCost;
    if (Array.isArray(m.cost) && m.cost.length > 0) {
      const primaryTier = m.cost[0];
      nativeCost = {
        name: m.name || m.id,
        providerID: m.providerID,
        inputPerMillion: primaryTier.input ?? 0,
        outputPerMillion: primaryTier.output ?? 0,
        cacheReadPerMillion: primaryTier.cache?.read ?? 0,
        cacheWritePerMillion: primaryTier.cache?.write ?? 0,
        contextLimit: m.limit?.context,
        outputLimit: m.limit?.output,
        ...extractCapabilities(m),
        source: "opencode-native",
        updatedAt: now
      };
    }
    const external = matrix[fullId] || matrix[shortId];
    const nativeCaps = extractCapabilities(m);
    const effective = {
      name: m.name || external?.name || m.id,
      providerID: m.providerID || external?.providerID,
      inputPerMillion: nativeCost?.inputPerMillion ?? external?.inputPerMillion ?? 0,
      outputPerMillion: nativeCost?.outputPerMillion ?? external?.outputPerMillion ?? 0,
      cacheReadPerMillion: nativeCost?.cacheReadPerMillion ?? external?.cacheReadPerMillion ?? 0,
      cacheWritePerMillion: nativeCost?.cacheWritePerMillion ?? external?.cacheWritePerMillion ?? 0,
      contextLimit: m.limit?.context ?? external?.contextLimit,
      outputLimit: m.limit?.output ?? external?.outputLimit,
      inputModalities: nativeCaps.inputModalities ?? external?.inputModalities,
      outputModalities: nativeCaps.outputModalities ?? external?.outputModalities,
      attachment: nativeCaps.attachment ?? external?.attachment,
      reasoning: nativeCaps.reasoning ?? external?.reasoning,
      toolCall: nativeCaps.toolCall ?? external?.toolCall,
      structuredOutput: nativeCaps.structuredOutput ?? external?.structuredOutput,
      source: nativeCost ? "opencode" : external?.source ?? "estimated",
      updatedAt: now
    };
    matrix[fullId] = effective;
    matrix[shortId] = effective;
    if (m.id)
      matrix[m.id] = effective;
  }
  return matrix;
}
function formatUSD(amount) {
  if (amount === undefined || isNaN(amount))
    return "N/A";
  if (amount === 0)
    return "$0.00";
  if (amount < 0.01)
    return `$${amount.toFixed(4)}`;
  if (amount < 0.1)
    return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}
function lookupModelPrice(model, matrix = {}) {
  const fullId = (model?.id || "").toLowerCase();
  const shortId = (model?.modelID || fullId.split("/")[1] || fullId).toLowerCase();
  const found = matrix[fullId] || matrix[shortId] || (model?.id ? matrix[model.id] : undefined);
  if (found) {
    const merged = { ...found };
    const own = extractCapabilities(model);
    for (const key of Object.keys(own)) {
      if (merged[key] === undefined)
        merged[key] = own[key];
    }
    return merged;
  }
  return {
    inputPerMillion: model?.cost?.[0]?.input ?? 0,
    outputPerMillion: model?.cost?.[0]?.output ?? 0,
    cacheReadPerMillion: model?.cost?.[0]?.cache?.read ?? 0,
    cacheWritePerMillion: model?.cost?.[0]?.cache?.write ?? 0,
    contextLimit: model?.limit?.context,
    outputLimit: model?.limit?.output,
    ...extractCapabilities(model)
  };
}
var MODALITY_LABELS = {
  image: "Image",
  pdf: "PDF",
  audio: "Audio",
  video: "Video"
};
var modalityLabel = (modality) => MODALITY_LABELS[modality.toLowerCase()] ?? modality;
function formatModelCapabilities(detail) {
  const parts = [];
  const inputs = (detail?.inputModalities ?? []).filter((m) => m.toLowerCase() !== "text");
  for (const modality of inputs)
    parts.push(modalityLabel(modality));
  if (detail?.attachment && inputs.length === 0)
    parts.push("Files");
  if (detail?.reasoning)
    parts.push("Reasoning");
  if (detail?.toolCall)
    parts.push("Tool calling");
  if (detail?.structuredOutput)
    parts.push("Structured output");
  for (const modality of (detail?.outputModalities ?? []).filter((m) => m.toLowerCase() !== "text")) {
    parts.push(`${modalityLabel(modality)} output`);
  }
  if (parts.length > 0)
    return parts.join(" \xB7 ");
  return detail?.inputModalities ? "Text only" : "N/A";
}
var modelLabel = (model) => String(model?.name || model?.id || "").toLowerCase();
function compareModelsByName(a, b) {
  return modelLabel(a).localeCompare(modelLabel(b));
}
function compareModelsByInputPrice(a, b, matrix = {}) {
  const diff = lookupModelPrice(a, matrix).inputPerMillion - lookupModelPrice(b, matrix).inputPerMillion;
  return diff !== 0 ? diff : compareModelsByName(a, b);
}
function sortModels(models, mode, matrix = {}) {
  const compare = mode === "input" ? (a, b) => compareModelsByInputPrice(a, b, matrix) : compareModelsByName;
  return [...models].sort(compare);
}

// src/index.ts
var src_default = Plugin.define({
  id: "model-pricing",
  async setup(ctx) {
    let memoryMatrix = {};
    let hidden = parseHiddenRefs(await ctx.storage.get("hidden-models"));
    let catalog = [];
    const getTodayString = () => new Date().toISOString().slice(0, 10);
    async function syncPrices(force = false) {
      const today = getTodayString();
      const lastSync = await ctx.storage.get("last_sync");
      if (!force && lastSync === today) {
        const stored = await ctx.storage.get("pricing_matrix");
        if (stored && Object.keys(stored).length > 0) {
          memoryMatrix = stored;
          return memoryMatrix;
        }
      }
      console.log(`[model-pricing] ${force ? "Forcing" : "First access today:"} syncing model prices...`);
      const externalPricing = await fetchExternalPricing();
      let opencodeModels = [];
      try {
        const res = await ctx.model.list();
        opencodeModels = Array.isArray(res) ? res : res?.data ?? [];
      } catch {}
      memoryMatrix = buildPricingMatrixFromOpenCode(opencodeModels, externalPricing);
      await ctx.storage.set("pricing_matrix", memoryMatrix);
      await ctx.storage.set("last_sync", today);
      await ctx.storage.set("last_sync_timestamp", new Date().toISOString());
      try {
        await ctx.model.reload();
      } catch {}
      return memoryMatrix;
    }
    await syncPrices(false);
    const rpcRegistration = await ctx.rpc.register(ModelPricingRpc, {
      getPrices: async () => {
        if (Object.keys(memoryMatrix).length === 0) {
          const stored = await ctx.storage.get("pricing_matrix");
          if (stored)
            memoryMatrix = stored;
        }
        return memoryMatrix;
      },
      forceRefresh: async () => {
        const matrix = await syncPrices(true);
        await rpcRegistration.events.emit("updated", matrix);
        return {
          success: true,
          count: Object.keys(matrix).length,
          timestamp: new Date().toISOString()
        };
      },
      listHidden: async () => ({ hidden }),
      listCatalog: async () => {
        if (catalog.length === 0) {
          try {
            await ctx.model.reload();
          } catch {}
        }
        return { models: catalog };
      },
      setHidden: async (input) => {
        hidden = parseHiddenRefs(input);
        await ctx.storage.set("hidden-models", { hidden });
        await ctx.model.reload();
        await rpcRegistration.events.emit("hiddenChanged", { hidden });
        return { hidden };
      }
    });
    await ctx.model.transform((editor) => {
      const hiddenKeys = new Set(hidden.map(hiddenKeyOf));
      const rows = [];
      editor.list().forEach((model) => {
        const modelKey = hiddenKeyOf({ providerID: model.providerID, modelID: model.id });
        rows.push({
          providerID: model.providerID,
          modelID: model.id,
          name: model.name || model.id,
          enabled: model.enabled !== false,
          hidden: hiddenKeys.has(modelKey),
          type: typeof model.type === "string" ? model.type : undefined
        });
        const key = model.id.toLowerCase();
        const shortKey = (model.modelID || model.id.split("/")[1] || model.id).toLowerCase();
        const price = memoryMatrix[key] || memoryMatrix[shortKey] || memoryMatrix[model.id];
        if (price && (!model.cost || model.cost.length === 0)) {
          model.cost = [
            {
              input: price.inputPerMillion,
              output: price.outputPerMillion,
              cache: {
                read: price.cacheReadPerMillion,
                write: price.cacheWritePerMillion
              }
            }
          ];
        }
        if (hiddenKeys.has(modelKey)) {
          editor.update(model.providerID, model.id, (target) => {
            target.enabled = false;
          });
        }
      });
      catalog = rows;
    });
    console.log("[model-pricing] Model pricing plugin initialized.");
  }
});
export {
  src_default as default
};
