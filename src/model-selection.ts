/**
 * Pure helpers used by the pricing dialog to resolve the session that owns the
 * prompt and to validate/model identifiers before calling OpenCode.
 *
 * No OpenTUI/Solid imports here on purpose: this module is unit-tested with
 * `node --test` and must stay independent from the TUI runtime.
 */

/** Minimal shape of `context.ui.router.current()`. */
export interface RouteLike {
  readonly type: string;
  readonly sessionID?: string;
}

/** Provider + model identifiers accepted by `session.switchModel`. */
export interface ModelTarget {
  readonly providerID: string;
  readonly modelID: string;
}

/** Shape of `context.ui.model.current()`. */
export interface ModelSelectionLike {
  readonly providerID: string;
  readonly modelID: string;
}

/** Shape of `SessionInfo.model` (`ModelRef`). */
export interface ModelRefLike {
  readonly providerID?: string;
  readonly id?: string;
}

/** Stored reference for a model hidden from the built-in /models selector. */
export interface HiddenRefLike {
  readonly providerID: string;
  readonly modelID: string;
  readonly name?: string;
}

/** Storage/RPC refs use the catalog id; keys stay lowercase and provider-scoped. */
export function hiddenKeyOf(ref: {
  readonly providerID?: string;
  readonly modelID?: string;
}): string {
  return `${ref.providerID ?? ""}/${ref.modelID ?? ""}`.toLowerCase();
}

/** Whether a catalog model is in the hidden-key set. */
export function isHiddenModel(
  model: { readonly providerID?: string; readonly id?: string; readonly modelID?: string },
  hiddenKeys: ReadonlySet<string>,
): boolean {
  return hiddenKeys.has(
    hiddenKeyOf({ providerID: model.providerID, modelID: model.id || model.modelID }),
  );
}

/**
 * Adds hidden models that are missing from the live catalog (disabled candidates
 * are absent from /api/model) so the dialog can always list and restore them.
 */
export function mergeHiddenModels<T extends {
  providerID?: string;
  id?: string;
  modelID?: string;
  name?: string;
}>(models: readonly T[], hiddenRefs: readonly HiddenRefLike[]): T[] {
  const known = new Set(models.map((m) => hiddenKeyOf({ providerID: m.providerID, modelID: m.id || m.modelID })));
  const merged: T[] = [...models];
  for (const ref of hiddenRefs) {
    const key = hiddenKeyOf(ref);
    if (known.has(key)) continue;
    known.add(key);
    merged.push({
      providerID: ref.providerID,
      id: ref.modelID,
      modelID: ref.modelID,
      name: ref.name,
    } as T);
  }
  return merged;
}

/**
 * Unions two model lists by provider-scoped catalog key, keeping the first
 * occurrence. The dialog merges additive sources (local TUI list, server
 * `editor.list()` catalog, hide-plugin catalog): a source that answers
 * empty or stale must never drop models another source still knows, hidden
 * models included.
 */
export function unionModels<T extends {
  providerID?: string;
  id?: string;
  modelID?: string;
}>(base: readonly T[], extra: readonly T[]): T[] {
  const merged: T[] = [...base];
  const known = new Set(
    base.map((m) => hiddenKeyOf({ providerID: m.providerID, modelID: m.id || m.modelID })),
  );
  for (const model of extra) {
    const key = hiddenKeyOf({ providerID: model.providerID, modelID: model.id || model.modelID });
    if (known.has(key)) continue;
    known.add(key);
    merged.push(model);
  }
  return merged;
}

/**
 * Returns the session displayed by the prompt, or `undefined` when the prompt
 * is not attached to a session (home route).
 */
export function resolveActiveSessionID(route: RouteLike | undefined): string | undefined {
  if (!route || route.type !== "session") return undefined;
  const sessionID = route.sessionID;
  if (typeof sessionID !== "string") return undefined;
  const trimmed = sessionID.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Normalizes a model from the catalog into the identifiers the server API
 * expects. `id` is the catalog identifier used by `session.switchModel`; for
 * aliased models `modelID` is the provider-facing value, so it is only a
 * fallback (most providers expose the same value in both fields).
 */
export function toModelTarget(model: {
  readonly providerID?: string;
  readonly modelID?: string;
  readonly id?: string;
} | undefined): ModelTarget {
  const providerID = typeof model?.providerID === "string" ? model.providerID.trim() : "";
  const catalogModelID = typeof model?.id === "string" ? model.id.trim() : "";
  const providerModelID = typeof model?.modelID === "string" ? model.modelID.trim() : "";
  const modelID = catalogModelID || providerModelID;

  if (!providerID) throw new Error("The selected model has no provider ID.");
  if (!modelID) throw new Error("The selected model has no model ID.");

  return { providerID, modelID };
}

/** Whether the prompt already uses the target model (variant is preserved). */
export function isSameModel(
  selection: ModelSelectionLike | undefined,
  target: ModelTarget,
): boolean {
  if (!selection) return false;
  return selection.providerID === target.providerID && selection.modelID === target.modelID;
}

/** Whether a committed `SessionInfo.model` matches the target model. */
export function matchesModelRef(ref: ModelRefLike | undefined, target: ModelTarget): boolean {
  if (!ref) return false;
  return ref.providerID === target.providerID && ref.id === target.modelID;
}

/** Human-readable identifier for error messages. */
export function describeModelRef(ref: ModelRefLike | undefined): string {
  if (!ref || !ref.providerID || !ref.id) return "unknown";
  return `${ref.providerID}/${ref.id}`;
}

/** Extracts a message from an unknown thrown value. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error.length > 0) return error;
  return "Unknown error";
}
