import { Plugin } from "@opencode/plugin";
import { hiddenKeyOf } from "./model-selection.js";
import {
  ModelPricingRpc,
  parseHiddenRefs,
  type CatalogModelRef,
  type HiddenModelRef,
  type PricingMatrix,
} from "./rpc.js";
import {
  fetchExternalPricing,
  buildPricingMatrixFromOpenCode,
} from "./pricing.js";

export default Plugin.define({
  id: "model-pricing",
  async setup(ctx) {
    let memoryMatrix: PricingMatrix = {};
    // Shared with the standalone hide-model plugin: the same persisted list
    // drives /models, so both plugins stay consistent when installed together.
    let hidden: HiddenModelRef[] = parseHiddenRefs(await ctx.storage.get("hidden-models"));
    // `editor.list()` is the only source that includes disabled candidates, so the
    // dialog can list every model instead of just the enabled ones from /api/model.
    let catalog: CatalogModelRef[] = [];

    const getTodayString = () => new Date().toISOString().slice(0, 10);

    async function syncPrices(force = false): Promise<PricingMatrix> {
      const today = getTodayString();
      const lastSync = (await ctx.storage.get("last_sync")) as string | undefined;

      if (!force && lastSync === today) {
        const stored = (await ctx.storage.get("pricing_matrix")) as PricingMatrix | undefined;
        if (stored && Object.keys(stored).length > 0) {
          memoryMatrix = stored;
          return memoryMatrix;
        }
      }

      console.log(`[model-pricing] ${force ? "Forcing" : "First access today:"} syncing model prices...`);

      const externalPricing = await fetchExternalPricing();

      let opencodeModels: any[] = [];
      try {
        const res = (await ctx.model.list()) as any;
        opencodeModels = Array.isArray(res) ? res : (res?.data ?? []);
      } catch {
        // Fallback silencioso
      }

      memoryMatrix = buildPricingMatrixFromOpenCode(opencodeModels, externalPricing);

      await ctx.storage.set("pricing_matrix", memoryMatrix);
      await ctx.storage.set("last_sync", today);
      await ctx.storage.set("last_sync_timestamp", new Date().toISOString());

      try {
        await ctx.model.reload();
      } catch {
        // Ignore when no models changed
      }

      return memoryMatrix;
    }

    // 1. Daily sync on first access
    await syncPrices(false);

    // 2. Registra o RPC
    const rpcRegistration = await ctx.rpc.register(ModelPricingRpc, {
      getPrices: async () => {
        if (Object.keys(memoryMatrix).length === 0) {
          const stored = (await ctx.storage.get("pricing_matrix")) as PricingMatrix | undefined;
          if (stored) memoryMatrix = stored;
        }
        return memoryMatrix;
      },
      forceRefresh: async () => {
        const matrix = await syncPrices(true);
        await rpcRegistration.events.emit("updated", matrix);
        return {
          success: true,
          count: Object.keys(matrix).length,
          timestamp: new Date().toISOString(),
        };
      },
      listHidden: async () => ({ hidden }),
      listCatalog: async () => {
        // The transform callback only runs when OpenCode recomputes the model
        // catalog, which may not have happened yet when the dialog first
        // opens. Reloading recomputes it (running every transform, ours
        // included) so the full catalog — hidden models included — is there.
        if (catalog.length === 0) {
          try {
            await ctx.model.reload();
          } catch {
            // Keep whatever the transform captured; the dialog also merges
            // the local TUI list and the hide plugin catalog.
          }
        }
        return { models: catalog };
      },
      setHidden: async (input) => {
        hidden = parseHiddenRefs(input);
        await ctx.storage.set("hidden-models", { hidden });
        await ctx.model.reload();
        await rpcRegistration.events.emit("hiddenChanged", { hidden });
        return { hidden };
      },
    });

    // 3. Inject native costs without modifying original model display names
    await ctx.model.transform((editor) => {
      const hiddenKeys = new Set(hidden.map(hiddenKeyOf));
      const rows: CatalogModelRef[] = [];
      editor.list().forEach((model) => {
        const modelKey = hiddenKeyOf({ providerID: model.providerID, modelID: model.id });
        rows.push({
          providerID: model.providerID,
          modelID: model.id,
          name: model.name || model.id,
          enabled: model.enabled !== false,
          hidden: hiddenKeys.has(modelKey),
          type: typeof model.type === "string" ? model.type : undefined,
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
                write: price.cacheWritePerMillion,
              },
            },
          ];
        }

        // Disabling (instead of removing) keeps explicit --model resolution
        // working while taking the model out of the /models selector.
        if (hiddenKeys.has(modelKey)) {
          editor.update(model.providerID, model.id, (target) => {
            target.enabled = false;
          });
        }
      });
      catalog = rows;
    });

    console.log("[model-pricing] Model pricing plugin initialized.");
  },
});
