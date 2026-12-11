export interface ModelPriceDetail {
  name?: string;
  providerID?: string;
  inputPerMillion: number;
  outputPerMillion: number;
  cacheReadPerMillion: number;
  cacheWritePerMillion: number;
  contextLimit?: number;
  outputLimit?: number;
  /** Modality tokens from models.dev/native data, e.g. `["text", "image", "pdf"]`. */
  inputModalities?: readonly string[];
  outputModalities?: readonly string[];
  attachment?: boolean;
  reasoning?: boolean;
  toolCall?: boolean;
  structuredOutput?: boolean;
  source?: string;
  updatedAt?: string;
}

export type PricingMatrix = Record<string, ModelPriceDetail>;

/** Model marked as hidden from the built-in /models selector. */
export interface HiddenModelRef {
  readonly providerID: string;
  readonly modelID: string;
  readonly name: string;
}

export interface HiddenModelState {
  readonly hidden: readonly HiddenModelRef[];
}

/** Full catalog row captured from `editor.list()`, including disabled candidates. */
export interface CatalogModelRef {
  readonly providerID: string;
  readonly modelID: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly hidden: boolean;
  readonly type?: string;
}

export interface CatalogState {
  readonly models: readonly CatalogModelRef[];
}

function stdSchema(validator?: (val: any) => string | null) {
  return {
    "~standard": {
      version: 1,
      vendor: "model-pricing",
      validate: (value: any) => {
        const issue = validator ? validator(value) : null;
        return issue ? { issues: [{ message: issue }] } : { value };
      },
    },
  };
}

const hiddenStateSchema = stdSchema((value: any) => {
  if (!value || typeof value !== "object") return "Expected an object with hidden models";
  const hidden = value.hidden;
  if (!Array.isArray(hidden)) return "Expected hidden to be an array";
  for (const ref of hidden) {
    if (!ref || typeof ref !== "object") return "Invalid hidden model reference";
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") {
      return "Invalid hidden model reference";
    }
  }
  return null;
});

const catalogStateSchema = stdSchema((value: any) => {
  if (!value || typeof value !== "object") return "Expected an object with catalog models";
  const models = value.models;
  if (!Array.isArray(models)) return "Expected models to be an array";
  for (const ref of models) {
    if (!ref || typeof ref !== "object") return "Invalid catalog model reference";
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") {
      return "Invalid catalog model reference";
    }
  }
  return null;
});

/** RPC contract of the standalone hide plugin, used only to read/write its state. */
const hideRefSchema = {
  type: "object",
  properties: {
    providerID: { type: "string" },
    modelID: { type: "string" },
    name: { type: "string" },
  },
  required: ["providerID", "modelID", "name"],
  additionalProperties: false,
} as const;

const hideStateJsonSchema = {
  type: "object",
  properties: {
    models: { type: "array", items: hideRefSchema },
    hidden: { type: "array", items: hideRefSchema },
  },
  required: ["models", "hidden"],
  additionalProperties: false,
} as const;

export const HideModelBridge = {
  id: "hide-model",
  events: {
    changed: { schema: hideStateJsonSchema },
  },
  methods: {
    list: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: hideStateJsonSchema,
    },
    set: {
      input: {
        type: "object",
        properties: { hidden: { type: "array", items: hideRefSchema } },
        required: ["hidden"],
        additionalProperties: false,
      },
      output: hideStateJsonSchema,
    },
  },
} as const;

export const ModelPricingRpc = {
  id: "model-pricing",
  events: {
    updated: {
      schema: stdSchema(),
    },
    hiddenChanged: {
      schema: hiddenStateSchema,
    },
  },
  methods: {
    getPrices: {
      input: stdSchema(),
      output: stdSchema(),
    },
    forceRefresh: {
      input: stdSchema(),
      output: stdSchema(),
    },
    listHidden: {
      input: stdSchema(),
      output: hiddenStateSchema,
    },
    listCatalog: {
      input: stdSchema(),
      output: catalogStateSchema,
    },
    setHidden: {
      input: hiddenStateSchema,
      output: hiddenStateSchema,
    },
  },
};

/** Normalizes `unknown` RPC/storage values; accepts `{ hidden: [...] }` or a bare array. */
export function parseHiddenRefs(value: unknown): HiddenModelRef[] {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as any).hidden)
      ? (value as any).hidden
      : [];
  const refs: HiddenModelRef[] = [];
  for (const candidate of source) {
    if (!candidate || typeof candidate !== "object") continue;
    const ref = candidate as Partial<HiddenModelRef>;
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") continue;
    refs.push({
      providerID: ref.providerID,
      modelID: ref.modelID,
      name: typeof ref.name === "string" ? ref.name : ref.modelID,
    });
  }
  return refs;
}

/** Normalizes `unknown` RPC values; accepts `{ models: [...] }` or a bare array. */
export function parseCatalogModels(value: unknown): CatalogModelRef[] {
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object" && Array.isArray((value as any).models)
      ? (value as any).models
      : [];
  const refs: CatalogModelRef[] = [];
  for (const candidate of source) {
    if (!candidate || typeof candidate !== "object") continue;
    const ref = candidate as Partial<CatalogModelRef>;
    if (typeof ref.providerID !== "string" || typeof ref.modelID !== "string") continue;
    refs.push({
      providerID: ref.providerID,
      modelID: ref.modelID,
      name: typeof ref.name === "string" ? ref.name : ref.modelID,
      enabled: ref.enabled !== false,
      hidden: ref.hidden === true,
      type: typeof ref.type === "string" ? ref.type : undefined,
    });
  }
  return refs;
}
