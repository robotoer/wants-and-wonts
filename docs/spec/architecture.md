# Architecture notes

How the app is put together, and why it's this small.

## Shape of the app

```mermaid
flowchart TB
  subgraph Pure logic ["Pure TypeScript (no React, no browser) — where the rules live"]
    SH[shared/<br/>bytes, protocol, AES-GCM]
    ME[src/menu/<br/>menu-editing, keyboard, templates]
    LN[src/links/<br/>compare-slug, data-encoder]
    CP[src/compare/<br/>matching, filters, answer-cells, insights]
    CV[src/conversation/<br/>agenda, parts, merge, format, coach]
    IE[src/import-export/ + src/insights/<br/>importers & creature cards]
    SY[src/sync/ + src/live/<br/>engine, 3-way merge, transport, boxes]
  end
  subgraph React ["React shell, routes and hooks"]
    APP[src/App.tsx<br/>top-level layout & route table]
    PAGES[src/pages/<br/>route containers & page views]
    COMP[src/components/<br/>rows, dialogs, menu-editor/, discuss/, sync/]
    ST[src/storage/<br/>useAutosave, localStorage store]
  end
  LS[(localStorage)]
  W[(server/<br/>Cloudflare Worker + D1)]
  PAGES --> ME & LN & CP & CV & IE & SY
  SY --> SH
  W --> SH
  PAGES --> ST --> LS
  SY -. optional E2EE sync / live boxes .-> W
```

Nearly every rule in the [spec](README.md) lives in the pure domain packages on the left, which is why they can be tested with property tests and modelled in Dafny/LemmaScript without rendering anything. React is the thin layer that shows state and turns DOM events into calls to those functions. `useAutosave`, `sync/engine`, and `server/src/notify` are the pieces of real concurrency, and each has its own TLA+ model.

By default, everything stays local: menus are saved in `localStorage`, and share links carry the whole menu (compressed JSON) in the query string. Supporters can optionally turn on end-to-end encrypted sync, live shared conversations, and the AI conversation coach through the Cloudflare Worker in `server/`, which shares wire and crypto primitives with the browser via `shared/`.

## Toolchain

| | |
| --- | --- |
| Build and dev server | Vite (`vite.config.mts`), output in `build/`, served by the Worker (the old address's hand-off page builds to `build-handoff/`) |
| Unit, component and property tests | Vitest + React Testing Library + fast-check |
| End-to-end | Playwright |
| Proofs | LemmaScript and Dafny (`yarn verify`), TLA+/TLC (in CI) |
| Runtime dependencies | React, React DOM, React Router, pako, web-vitals, two pixel fonts, an avatar generator |

## History: what was removed, and why (2026-11)

The app used to run on Create React App, with an in-browser IPFS node (Helia/libp2p) as a second storage layer, and Storybook + Chromatic for component review. Measured before removal:

| | Before | After |
| --- | --- | --- |
| Known vulnerable packages (`yarn npm audit`) | 106 advisories (1 critical, 36 high) | **0** |
| Installed packages | ~1,600 | **164** |
| App JavaScript | 1.87 MB (525 KB gzipped) | **420 KB (123 KB gzipped)** |

- **IPFS didn't earn its weight.** It was about 70% of the download and took seconds to start, but menus travel inside links and nothing pinned them to a public gateway, so nobody ever fetched a menu over IPFS. `localStorage` already did the saving. Old IPFS-era copies in `localStorage` are still read (SV-9).
- **Create React App is unmaintained** and brought ~1,100 packages, including nearly all the vulnerable ones. Vite + Vitest needed almost no code changes.
- **Storybook and Chromatic** added ~260 packages, and the visual review wasn't being used. Component behaviour is covered by unit and e2e tests.

React itself was always about 3% of the download and does real work (focus that survives fast typing, undo/redo, the keyboard mode machine, dialogs, autosave), so it stays.

## Known limitation worth fixing next

**Groups are stored in a plain object** keyed by name. That's why group names need care (`__proto__`, ED-12), and why groups named only with digits always sort first (KL-1 in the [verification map](README.md#11-verification-map)). An ordered array, `[{ name, items }]`, would remove both. It changes the link format, so it needs a version marker and a reader for old links. Best done together with the planned sync work, which gives menus stable ids anyway.
