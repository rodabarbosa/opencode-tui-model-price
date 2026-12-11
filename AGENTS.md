# AGENTS.md

OpenCode v2 plugin that shows model token prices in a split-view TUI dialog.
Sources live in `src/`; `bun run bundle` compiles them into the committed
`dist/`, which is what `package.json` `exports` publishes.

## Entrypoints (`package.json` `exports`)

| Export | Source | Published file | Role |
| ------ | ------ | -------------- | ---- |
| `.` | `src/index.ts` | `dist/index.js` | Server plugin: daily sync, `ctx.storage` cache, RPC, injects `model.cost` |
| `./tui` | `src/tui.tsx` | `dist/tui.js` | OpenTUI/Solid `/models-price` dialog (CLI TUI) |
| `./rpc` | `src/rpc.ts` | `dist/rpc.js` | Shared RPC contract, `PricingMatrix`, hidden-model and catalog types |

The TUI must ship as JS: OpenCode loads packages from `~/.cache/opencode/npm`
without transforming `.tsx`, so raw sources resolve `@opentui/solid`/`solid-js`
from the plugin's own `node_modules`, creating a second Solid instance and a
render loop (dialog opens but stops responding).

Pure support modules: `src/pricing.ts` (fetch/normalize/format, price lookup and
model sorting) and `src/model-selection.ts` (session/model helpers, hidden-key
normalization and catalog merge). Adding an entrypoint requires updating
`package.json` `exports` and `scripts/bundle.ts` — OpenCode discovers the plugin
through them.

## Commands

```bash
npm test        # node --test tests/ — the only automated check
bun run bundle  # compiles src/* into dist/ (prepublishOnly runs it)
node --test --test-name-pattern="toModelTarget" tests/model-selection.test.ts
opencode plugin add rodabarbosa/opencode-tui-model-price   # install/update the package
./install.sh    # wrapper for the same command
```

- No lint, typecheck, formatter or CI is configured. Do not invent them.
- `dist/` is generated but committed; never edit it by hand.
- Do **not** name an npm script `build`: npm/pacote runs it while preparing a Git
  dependency, which breaks `opencode plugin add <git-spec>`. Use `bundle`.
- `bun install` creates `node_modules/` (git-ignored) only for the build tooling
  (`@opentui/solid`); it is not shipped and not a runtime dependency.
- Manual check: edit `src/`, run `bun run bundle`, then `/reload` inside OpenCode
  (v2 watches plugin files).

## Distribution

The plugin is a publishable package and **must stay installable with
`opencode plugin add`** — from Git and from npm (`opencode-model-pricing`,
published at 1.0.0).

```bash
opencode plugin add rodabarbosa/opencode-tui-model-price   # Git (works now)
opencode plugin add opencode-model-pricing                # npm (after `npm publish`)
```

Rules:

- `package.json` keeps `name: opencode-model-pricing`, `type: module`, the
  `exports` map (`.`, `./tui`, `./rpc`) pointing at `dist/*.js`, and the `files`
  allowlist (`dist`, `AGENTS.md`, `install.sh`, `README.md`). There is no `main`
  and no `bin`.
- `dist/` is built with `bun run bundle` and committed, so Git installs work
  without a toolchain on the consumer side. `prepublishOnly` rebuilds it.
- `@opencode/plugin` is an optional peer: the OpenCode runtime provides it.
  `@opentui/core`, `@opentui/solid` and `solid-js` are required peers as a
  fallback: `dist/tui.js` imports them as bare specifiers, which the host usually
  maps to its own instances; the installed copies cover hosts that do not.
- `npm publish` ships the compiled entrypoints; verify with `npm pack --dry-run`
  (7 files: `package.json`, docs, `install.sh`, `dist/*.js`, no tests/src).
- Verify the install in an isolated config before releasing:

  ```bash
  XDG_CONFIG_HOME=/tmp/opencode/inst/config XDG_CACHE_HOME=/tmp/opencode/inst/cache \
    npm_config_min_release_age=0 opencode plugin add rodabarbosa/opencode-tui-model-price
  ```

  It must print `Plugin "..." installed and added to <config>` and leave the real
  `~/.config/opencode` untouched. Then start `opencode --standalone` in the same
  env, run `/models-price` and confirm the dialog accepts typing (a render loop
  shows the dialog but ignores input). The user's `~/.npmrc` sets
  `min-release-age=7`, so a version published minutes ago is refused without
  `npm_config_min_release_age=0`.
- Bump `version` for every published change; the Git spec always installs the
  default branch. Keep README installation steps and `install.sh` in sync with the
  package name and repository path.

## Conventions that are easy to get wrong

- **English only** for every user-visible string: UI labels, toasts, logs, README.
- Source-to-source imports use `.js` extensions (NodeNext) even though the files
  are `.ts`; tests import `../src/*.ts` directly because `node --test` strips types.
- `src/tui.tsx` line 1 must keep `/** @jsxImportSource @opentui/solid */`;
  `tsconfig.json` defaults to `solid-js`. Any new file rendering OpenTUI primitives
  needs the same pragma.
- Keep `src/model-selection.ts` and `src/pricing.ts` free of OpenTUI/Solid/OpenCode
  imports — they are the only modules testable outside the runtime.
- Names differ on purpose: directory/repo `opencode-tui-model-price`, package
  `opencode-model-pricing`, plugin ids `model-pricing` (server) and
  `model-pricing-tui` (TUI). Renaming one means renaming every reference
  (README, `install.sh`, config).

## Behavior invariants

- Do **not** override the built-in `/models`; `/models-price` is the only command.
- Capture the prompt's session at dialog open with
  `resolveActiveSessionID(context.ui.router.current())`. Never use
  `session.list()[0]` — that is only the most recently updated session.
- Without a session the dialog is browse-only: `Enter` / double-click must be
  refused with a message and the dialog stays open.
- The dialog is sized to 70% of the terminal rows (`context.renderer.height`); the
  visible model window is computed in rows (group headers cost 2) and always keeps
  the selection visible.
- Each group is sorted by name by default; `Ctrl+S` (or the footer `[Sort: ...]`
  button) toggles ascending input price with name as the tie-breaker.
- The footer stays two lines: hints plus clickable `[Refresh]` and `[Sort: ...]`,
  then the keyboard shortcuts. Keep the action group from shrinking.
- Switch models with the catalog `id` (`toModelTarget`), not the provider-facing
  `modelID`; confirm against the committed `session.model` before closing and keep
  the dialog open on error.
- Pricing is cached in `ctx.storage` under `pricing_matrix`, `last_sync` and
  `last_sync_timestamp`; `forceRefresh` re-fetches `https://models.dev/api.json`
  and emits `updated`. The `/price-refresh` slash command runs the same forced
  sync from anywhere (toast on completion/error) without opening the dialog;
  the dialog's `Ctrl+R` / `[Refresh]` share the same `refreshAllPrices` helper. Matrix lookups go full id → short id → raw id, all lowercase
  first. `lookupModelPrice` leaves `source` undefined when no price is known; the
  dialog renders `N/A` then, reserving `$0.00` for genuinely free models. The matrix
  also carries each model's capabilities (`inputModalities`/`outputModalities`,
  `attachment`, `reasoning`, `toolCall`, `structuredOutput` — native model first,
  models.dev filling gaps; `lookupModelPrice` backfills a stale cached matrix from
  the catalog model's own fields). The details card renders them via
  `formatModelCapabilities` next to the context/output limits.
- `ctx.model.transform` only fills `model.cost` when it is empty; never overwrite
  native prices or rename models.
- `/models-price` owns the hide-model feature too: `Ctrl+H` toggles the highlighted
  model. `ctx.storage` is scoped per plugin, so when the standalone hide plugin is
  installed the TUI reads/writes its hidden list via `HideModelBridge` (`hide-model/list`
  and `hide-model/set`) and falls back to `listHidden` / `setHidden` otherwise.
  The server transformer **disables** hidden models
  (`editor.update(..., target.enabled = false)`), never removes them.
- The dialog always lists the full catalog: the server captures `editor.list()`
  inside `ctx.model.transform` and exposes it through RPC `listCatalog`, because
  `/api/model` omits disabled candidates. `listCatalog` reloads the model
  catalog when it is still empty (the transform may not have run yet at first
  open). The TUI merges sources additively with `unionModels` — local TUI list,
  server catalog, hide plugin `models` — plus hidden refs via
  `mergeHiddenModels`, so an empty/stale answer from any single source never
  drops hidden models. Hidden rows are marked `[X]`; `Enter` on a hidden model
  is refused until `Ctrl+H` restores it.
- Hidden refs use the catalog `id` (`providerID/modelID`, all lowercase for keys);
  `parseHiddenRefs` normalizes every `unknown` RPC/storage payload before use;
  `parseCatalogModels` does the same for `listCatalog` responses.

## CLI + Desktop compatibility

- CLI is the primary target, but keep server/RPC/pricing modules free of TUI
  imports so the package can load outside the terminal.
- Treat `context.theme`, dialog, mouse and keymap APIs as CLI surfaces: use optional
  access and try/catch around unsupported calls, as the existing code does.
- Keep the README in sync when changing commands, keybindings, storage keys or behavior.
