# Audit pass 1 (accessibility and UX)

Scope: Home, Lab, Studio, Library, Classroom, Kits, Evidence, Atlas, Compare, Sandbox, Equations, Setup card (experiment `mechanics.pendulum-period`), at 1440x900 and 390x844, in light, dark and high-contrast (`data-theme=contrast`, with reduced motion emulated).

Method: Playwright against http://localhost:5180 (72 route/size/theme combinations), computed-style contrast on every visible text node (WCAG AA 4.5, or 3 for large text), 30 Tab presses per page checking for a visible focus ring, name/alt checks, horizontal overflow, clipped text, live regions, Rehearsal/Live text, animation count under reduced motion. axe-core is not installed and not in node_modules, so no axe run. Everything was done by script, so visual judgement (hierarchy, clutter) is limited to counts and text excerpts. Pass 1 only; later passes not run.

Passes (no action needed): no horizontal scroll at 390 on any route; no clipped visible text; every page has one h1 and one main; every `img` has alt; all dark and high-contrast text passes AA except the items below; reduced motion leaves 0 running animations; every route is reachable by keyboard and focus is visible everywhere except Atlas nodes (P1-1); a "Connected" status shows in the top bar on every page; no text-only colour-coding found where evidence labels appear (Measured / Illustrative text sits next to the colour on the Lab scene list).

## P0
None found.

## P1

1. **Atlas graph nodes have no visible focus ring.** Route `/atlas` (both sizes, all themes). File: `apps/web/src/atlas/AtlasPage.tsx`, `atlas.css`. The focusable `<g>` nodes (for example "Curriculum: FYSK1B00") show neither outline nor shadow when focused. Fix: `g:focus-visible > circle, g:focus-visible > rect { stroke: var(--focus); stroke-width: 3 }` or an outline on the group.

2. **Canvases have no accessible name.** Routes `/` (hero), `/lab/*` (2 canvases), `/sandbox`. Files: `shell/HeroScene.tsx`, `scene/**`, `virtual/Bench3D.tsx`. Screen readers meet an unlabelled graphic. Fix: `role="img"` plus `aria-label` with a one-sentence state ("Pendulum scene, bob at 142 mm, measured"). Decorative hero: `aria-hidden="true"`.

3. **Unlabelled text areas.** `/studio/*` (3 textareas: `studio/AssistPanel.tsx:121`, `StartPanel.tsx:152`, `fields.tsx:15`) and `/kits` (`kits/PartnerModule.tsx:69`). Placeholder is the only label, and it vanishes when typing. Fix: add `aria-label` ("Describe your question", "Field text", "Module JSON") or a visible `<label>`.

4. **Rehearsal / Live indicator missing where data is shown.** `/compare` and `/setup/*` show no source badge; Compare only mentions "rehearsal set" in body text, and the Setup card shows expected readings ("live range reads roughly 60-100 mm") with no marker that they are expected values. Evidence labels are text, so that part is fine. Fix: put `SourceIndicator` in the page header on Compare (set from the loaded runs); on Setup, label those values "Expected" (illustrative), not just "live range".

## P2

5. **Jargon on main surfaces** (first screen text, not detail panes). Library: VL53L5CX, ToF, schema, compiled, calibration. Evidence: NDJSON, compiler, aliasing, ESP32, sha256. Kits: VL53L5CX, ToF. Atlas: FFT, residual. Setup: manifest, SHA-256. Lab: "diagnostics", "calibration". Equations: residual. Fix: use plain words ("distance sensor", "checked", "difference from the model", "fingerprint"), and keep the technical term in a tooltip or a detail line below the fold. Home and Classroom are clean.

6. **Decorative separator fails contrast.** `/lab/*` `span.tg-sep` ("|", 1.26:1 light, 1.38:1 dark). File: `scene/renderers/Pendulum.tsx:185-191`. Fix: `aria-hidden="true"`; if kept for sighted users, colour `var(--ink-muted)`.

7. **Sandbox muted value below AA.** `/sandbox` light: `.sbx-muted` "450 mm" 4.36:1. File: `virtual/sandbox.css`. Fix: darken `.sbx-muted` to the muted token that meets 4.5:1.

8. **Tiny text.** `/sandbox` chart tick labels are 10px; `/setup/*` diagram labels ("pivot", "bob", "1") are 9-10px. Fix: 12px minimum (SVG `font-size` or `viewBox` scale).

9. **Primary action unclear on several screens.** Count of `.ts-btn--primary` per screen: Home 1, Compare 1, Setup 1, but Lab, Studio, Library, Classroom, Kits, Evidence, Atlas, Sandbox, Equations have 0. Either the main action uses another class, or there is none visually distinct. Check that Lab "Record", Studio "Check", Library "Open" read as the one main action. Home: 3 further large buttons ("Watch a 40-second run", "Browse experiments", "Create an experiment") sit beside "Try it live"; keep them visibly secondary.

10. **Tab-order check not finished.** The scripted Tab walk flagged a repeat-focus pattern on Lab, Library, Kits and Sandbox (same element selected twice in a row). It may only be radio groups or tab lists using arrow-key roving focus (which is correct), or a real keyboard trap. Verify in pass 2.

11. **Live regions.** Lab has 4, Equations 3, Sandbox 2, Home 1; Compare, Atlas and Library have none (fine, no changing measurements). Check in pass 2 that the Lab range-to-bob reading announces at a throttled rate, not every sample.

## Not checked this pass
axe-core rules; screen-reader output; the Studio diagnostics panel with a failing manifest; the Lab view with a recording in progress; the Classroom flow after a run exists; real-board (Live physical) versus Rehearsal states side by side.
