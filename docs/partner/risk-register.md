# Risk register

Short and honest. Likelihood and impact are our judgement, not measured.

| # | Risk | Type | Likelihood | Impact | Mitigation |
|---|---|---|---|---|---|
| 1 | Firmware currently emits only minimum distance, not the 64 zones, so the grid scene shows less than the sensor can give | Technical | High | Medium | Ship the min-distance experiment first; label zone data absent; streaming firmware profile is a separate piece of work |
| 2 | Serial port contention: another local process may hold the board, so a browser cannot open it | Technical | Medium | High | Support a bridge and a read-only feed; show the real source and its state in the UI |
| 3 | SDK is an alpha (1.0.0a16); wire format may change | Technical | Medium | Medium | Isolate parsing in one adapter with recorded fixtures as regression tests |
| 4 | Sample rate near 9.5 events per second limits what experiments are valid | Technical | Certain | Medium | Compiler checks sampling against the declared rate; experiments designed within it |
| 5 | WebSerial needs a desktop Chromium browser (Atech states this for uploads) | Technical | High | Medium | Document it; keep the bridge path for other browsers |
| 6 | Module coverage is narrow: only the distance sensor was verified on our board | Technical | High | Medium | Mark other modules as unverified in the registry until measured |
| 7 | Atech 3D files have no stated licence | Commercial | Certain | Low | Own geometry; ask Atech for terms (see `assets-licence.md`) |
| 8 | No agreement with Atech on branding, ownership or support | Commercial | Certain | High | Make no partnership claim; resolve in the open questions in `proposal.md` |
| 9 | Published prices are USD only, some kit contents unknown | Commercial | Certain | Low | Kits space shows `unknown` rather than estimating |
| 10 | Teachers may find compile-time checks noisy or no better than existing file-sharing | Commercial | Medium | High | Pilot measures authoring completion and setup errors; the hypothesis may fail |
| 11 | Incumbents (Vernier, PASCO) are established, with documented accessibility conformance | Commercial | Certain | Medium | Position on instrument-specific checks and portability, and meet WCAG-level basics ourselves |
| 12 | Event rules on prior code and vendor SDKs are not stated publicly | Process | Low | High | Ask organisers; keep history clear (see `docs/research/event-rules.md`) |
| 13 | Python SDK licence is MIT but the hardware and editor terms are unstated | Commercial | Medium | Medium | Confirm in writing before any redistribution |
