import type { ModelPriceDetail, PricingMatrix } from "./rpc.js";

const MODELS_DEV_URL = "https://models.dev/api.json";

interface ModelsDevModel {
  id?: string;
  name?: string;
  description?: string;
  limit?: { context?: number; output?: number };
  modalities?: { input?: string[]; output?: string[] };
  attachment?: boolean;
  reasoning?: boolean;
  tool_call?: boolean;
  structured_output?: boolean;
  cost?: {
    input?: number;
    output?: number;
    cache_read?: number;
    cache_write?: number;
  };
}

/** Capability fields carried on both models.dev and native OpenCode models. */
type CapabilitySourceLike = Partial<ModelPriceDetail> & {
  modalities?: { input?: unknown; output?: unknown };
  tool_call?: boolean;
  structured_output?: boolean;
};

const stringArray = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : undefined;

/**
 * Extracts the capability fields present on a raw models.dev/native model,
 * omitting absent ones so callers can fall back per-field to another source.
 */
function extractCapabilities(
  source: CapabilitySourceLike | undefined,
): Partial<ModelPriceDetail> {
  const capabilities: Partial<ModelPriceDetail> = {};
  const input = stringArray(source?.modalities?.input) ?? stringArray(source?.inputModalities);
  const output = stringArray(source?.modalities?.output) ?? stringArray(source?.outputModalities);
  if (input) capabilities.inputModalities = input;
  if (output) capabilities.outputModalities = output;
  if (typeof source?.attachment === "boolean") capabilities.attachment = source.attachment;
  if (typeof source?.reasoning === "boolean") capabilities.reasoning = source.reasoning;
  const toolCall = typeof source?.toolCall === "boolean" ? source.toolCall : source?.tool_call;
  if (typeof toolCall === "boolean") capabilities.toolCall = toolCall;
  const structuredOutput =
    typeof source?.structuredOutput === "boolean" ? source.structuredOutput : source?.structured_output;
  if (typeof structuredOutput === "boolean") capabilities.structuredOutput = structuredOutput;
  return capabilities;
}

interface ModelsDevProvider {
  models?: Record<string, ModelsDevModel>;
  [key: string]: unknown;
}

export async function fetchExternalPricing(): Promise<PricingMatrix> {
  const result: PricingMatrix = {};
  try {
    const res = await fetch(MODELS_DEV_URL);
    if (!res.ok) {
      console.warn(`[model-pricing] Failed to fetch from ${MODELS_DEV_URL}: HTTP ${res.status}`);
      return result;
    }
    const data = (await res.json()) as Record<string, ModelsDevProvider>;
    const now = new Date().toISOString();

    for (const [providerId, providerData] of Object.entries(data)) {
      if (!providerData || typeof providerData !== "object") continue;
      const modelsMap = providerData.models;
      if (!modelsMap || typeof modelsMap !== "object") continue;

      for (const [rawModelId, modelInfo] of Object.entries(modelsMap)) {
        if (!modelInfo || typeof modelInfo !== "object") continue;
        const cost = modelInfo.cost;
        if (!cost) continue;

        const detail: ModelPriceDetail = {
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
          updatedAt: now,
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

export function buildPricingMatrixFromOpenCode(
  opencodeModels: any,
  externalPricing: PricingMatrix = {}
): PricingMatrix {
  const matrix: PricingMatrix = { ...externalPricing };
  const now = new Date().toISOString();

  const list = Array.isArray(opencodeModels)
    ? opencodeModels
    : Array.isArray(opencodeModels?.data)
    ? opencodeModels.data
    : [];

  for (const m of list) {
    const fullId = (m.id || "").toLowerCase();
    const shortId = (m.modelID || fullId.split("/")[1] || fullId).toLowerCase();

    let nativeCost: ModelPriceDetail | undefined;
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
        updatedAt: now,
      };
    }

    const external = matrix[fullId] || matrix[shortId];
    // Capabilities come from the model itself even when it carries no native
    // cost tier; models.dev values only fill the gaps.
    const nativeCaps = extractCapabilities(m);

    const effective: ModelPriceDetail = {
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
      source: nativeCost ? "opencode" : (external?.source ?? "estimated"),
      updatedAt: now,
    };

    matrix[fullId] = effective;
    matrix[shortId] = effective;
    if (m.id) matrix[m.id] = effective;
  }

  return matrix;
}

export function formatUSD(amount: number | undefined): string {
  if (amount === undefined || isNaN(amount)) return "N/A";
  if (amount === 0) return "$0.00";
  if (amount < 0.01) return `$${amount.toFixed(4)}`;
  if (amount < 0.1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}

/** Ordering offered by the pricing dialog: by model name or by input price. */
export type ModelSortMode = "name" | "input";

/**
 * Resolves the price detail for a catalog model: the matrix is looked up by
 * full id, then by the provider-facing short id, then by the raw id, falling
 * back to the model's own native `cost` tier.
 */
export function lookupModelPrice(
  model:
    | {
        id?: string;
        modelID?: string;
        cost?: any[];
        limit?: any;
        modalities?: { input?: unknown; output?: unknown };
        attachment?: boolean;
        reasoning?: boolean;
        tool_call?: boolean;
        structured_output?: boolean;
      }
    | undefined,
  matrix: PricingMatrix = {},
): ModelPriceDetail {
  const fullId = (model?.id || "").toLowerCase();
  const shortId = (model?.modelID || fullId.split("/")[1] || fullId).toLowerCase();

  const found =
    matrix[fullId] || matrix[shortId] || (model?.id ? matrix[model.id] : undefined);
  if (found) {
    // A matrix cached before capabilities were recorded must not hide them
    // when the catalog model itself still carries them.
    const merged: ModelPriceDetail = { ...found };
    const own = extractCapabilities(model);
    for (const key of Object.keys(own) as (keyof ModelPriceDetail)[]) {
      if (merged[key] === undefined) (merged as any)[key] = own[key];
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
    ...extractCapabilities(model),
  };
}

const MODALITY_LABELS: Record<string, string> = {
  image: "Image",
  pdf: "PDF",
  audio: "Audio",
  video: "Video",
};

const modalityLabel = (modality: string): string =>
  MODALITY_LABELS[modality.toLowerCase()] ?? modality;

/**
 * One-line capability summary for the details card, e.g.
 * `Image · PDF · Reasoning · Tool calling`. Returns `Text only` when the
 * modalities are known but carry nothing beyond text, and `N/A` when no
 * capability data is available at all.
 */
export function formatModelCapabilities(detail: Partial<ModelPriceDetail> | undefined): string {
  const parts: string[] = [];
  const inputs = (detail?.inputModalities ?? []).filter(
    (m) => m.toLowerCase() !== "text",
  );
  for (const modality of inputs) parts.push(modalityLabel(modality));
  if (detail?.attachment && inputs.length === 0) parts.push("Files");
  if (detail?.reasoning) parts.push("Reasoning");
  if (detail?.toolCall) parts.push("Tool calling");
  if (detail?.structuredOutput) parts.push("Structured output");
  for (const modality of (detail?.outputModalities ?? []).filter(
    (m) => m.toLowerCase() !== "text",
  )) {
    parts.push(`${modalityLabel(modality)} output`);
  }
  if (parts.length > 0) return parts.join(" · ");
  return detail?.inputModalities ? "Text only" : "N/A";
}

const modelLabel = (model: any): string =>
  String(model?.name || model?.id || "").toLowerCase();

/** Alphabetical comparator (case-insensitive). */
export function compareModelsByName(a: any, b: any): number {
  return modelLabel(a).localeCompare(modelLabel(b));
}

/** Ascending input-price comparator, falling back to name on ties. */
export function compareModelsByInputPrice(
  a: any,
  b: any,
  matrix: PricingMatrix = {},
): number {
  const diff =
    lookupModelPrice(a, matrix).inputPerMillion -
    lookupModelPrice(b, matrix).inputPerMillion;
  return diff !== 0 ? diff : compareModelsByName(a, b);
}

/** Returns a sorted copy of the models for the given mode. */
export function sortModels(
  models: any[],
  mode: ModelSortMode,
  matrix: PricingMatrix = {},
): any[] {
  const compare =
    mode === "input"
      ? (a: any, b: any) => compareModelsByInputPrice(a, b, matrix)
      : compareModelsByName;
  return [...models].sort(compare);
}
