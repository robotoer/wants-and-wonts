# Notes for contributors and coding assistants

Wants & Won'ts (formerly Relationship Menu) is a small, local-first React app. Read [`docs/spec/README.md`](docs/spec/README.md) first: every behaviour has a rule ID (ED-2, CP-10, SV-5, …), and tests and proofs name the rule they check.

## Stack
- React 19 + TypeScript, built with **Vite**, tested with **Vitest** + React Testing Library, and **Playwright** for e2e.
- Yarn 4 (checked in under `.yarn/releases`), Node 26.
- Menus live in `localStorage` and inside share links (`pako`-compressed JSON, see `src/links/compare-slug.ts` and `public/llms.txt`). The only backend is the optional, end-to-end encrypted supporter sync (`server/`), sharing wire/crypto primitives in `shared/`.
- Hosted on one Cloudflare Worker at wantsandwonts.com (`server/wrangler.toml`), which serves the built app and `/v1/*`. The old address, relationship-menu.vercel.app, serves only the hand-off page (`vercel.json`, `handoff/`, `src/handoff/`); see HO-1…HO-10 in `docs/spec/sync.md`. Analytics via GA4, see [`docs/analytics.md`](docs/analytics.md).

## Commands
| Command | What it does |
| --- | --- |
| `yarn start` | Dev server (Vite) |
| `yarn build` | Type-check, then production build into `build/` |
| `yarn test` | Unit, component and property tests (Vitest; `--run` for a single run) |
| `yarn test:e2e` | Playwright end-to-end tests (starts its own dev servers: the app on port 3099, the hand-off page on 127.0.0.1:3098) |
| `yarn verify` | Formal checks (needs Dafny on your PATH; see `docs/spec/formal/`) |

## Where things live
- `shared/`: wire protocol constants, byte/base64url codecs, and AES-GCM block crypto shared by browser and Worker.
- `src/menu/`: `menu-editing.ts` (every edit as one pure function, proved in Dafny), `keyboard.ts` (key bindings & help table), `templates.ts`, `editor-model.ts`, `use-menu-undo.ts`, `library-info.ts`.
- `src/links/`: `compare-slug.ts` and `data-encoder.ts` (link/slug encoding and decoding).
- `src/compare/`: `data-comparer.ts`, `compare-filters.ts`, `compare-focus.ts`, `compare-insights.ts`, `answer-cells.ts` (proved with LemmaScript).
- `src/conversation/`: acyclic guided discussion package (`agenda.ts`, `model.ts`, `parts.ts`, `merge.ts`, `format.ts`, `store.ts`, `coach.ts`, `tips.ts`).
- `src/storage/`: `autosave.ts` (debounced, ordered saving, modelled in TLA+) and `storage.ts` / `menu-store.ts` (`localStorage`).
- `src/sync/` & `src/live/`: E2EE supporter sync runtime (`engine.ts`, `merge.ts`, `transport.ts`, `rotation.ts`, `notices.ts`, `runtime.ts`) and live conversation boxes (`useLive.ts`, `useLiveNotify.ts`).
- `src/import-export/`, `src/insights/`, `src/lib/`, `src/model/`: importers/exporters, creature cards, shared utilities/hooks (`dict.ts`, `async-queue.ts`, `use-modal-dialog.ts`, `use-copy-feedback.ts`), and domain types.
- `src/analytics.ts`: the only way to send analytics. Events are typed, and parameters are ids, counts and booleans only.
- `src/pages/`, `src/components/`: UI (with `components/menu-editor/`, `components/discuss/`, `components/sync/`). `src/__props__/`: fast-check property tests.

## Rules that matter
- **Privacy:** never send menu text, titles, names, notes, search text or links anywhere (analytics, logs, errors). The e2e test `e2e/analytics.spec.ts` checks this.
- **Group and title names are user text:** build objects keyed by them with `Object.create(null)` (a group can be called `__proto__`).
- **Edits go through `applyMenuChange`;** an edit that changes nothing must return the same object (that's how undo knows).
- **New behaviour gets a spec rule and a test that names it.** Prefer a pure function plus a property test over logic inside components.
- Keep dependencies minimal: check whether the platform (WebCrypto, `URLSearchParams`, CSS) already does it before adding a package.
