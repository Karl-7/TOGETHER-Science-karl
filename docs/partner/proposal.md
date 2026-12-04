# Proposal to Atech: classroom science on Atech modules

Status: draft for discussion. No partnership, endorsement or agreement exists. Items marked `[[VERIFY]]` must be filled in by the lead with facts checked against the running product before this is sent.

## Value exchange

Atech sells modular hardware that a student can assemble without soldering. A teacher who buys it still needs experiments: a protocol that works with the sensor on the desk, a way to see the readings, and a way to hand the result to a colleague. TOGETHER Science supplies that layer. For Atech, the potential gain is a reason for schools to buy sensor modules in quantity, and a library of tested experiments. For us, the gain is a real, documented instrument and a route to schools. We would ask Atech for technical guidance, early access to firmware changes, and clarity on the terms in the open questions below.

## What we built

All items below need confirmation before sending.

- A live scene driven by real telemetry from the Atech distance sensor over USB. `[[VERIFY]]` rate, latency and source label as observed on the day.
- A hero experiment with prediction, trials and comparison against a model. `[[VERIFY]]` which experiments run end to end.
- A teacher authoring flow with a compiler that checks units, sampling and instrument capability. `[[VERIFY]]` which checks are implemented and tested.
- Export and import of experiment packages, running on a second workspace. `[[VERIFY]]` demonstrated on a second machine.
- A kit planner that reports which experiments a given set of modules supports. `[[VERIFY]]` data source for module descriptors.
- Evidence labelling: every plotted quantity is marked measured, derived, predicted or illustrative, in text and line style. `[[VERIFY]]`.
- Test status and recorded fixtures. `[[VERIFY]]` test counts from the last green run.

## Integration boundary

We use the public Atech Python SDK (MIT, pre-release 1.0.0a16) and the board's USB serial line protocol, newline-delimited JSON at 115200 baud. We do not modify Atech firmware in the product path. Streaming of all 64 zones needs a firmware profile that would be ours unless Atech provides one; this is an open question. Atech 3D model files are not bundled (no stated licence). Packages contain data and named operators only, never executable code, so a package from a teacher cannot run arbitrary programs on a student's machine.

## Pilot: 4 to 6 weeks

Scope: one to three classrooms, one Atech board per group, distance-based experiments first. Compare with the teacher's current tool where one exists.

| Week | Activity |
|---|---|
| 1 | Install, teacher onboarding, baseline measurements with the current tool |
| 2 | Students run the hero experiment on real hardware |
| 3 to 4 | Teachers author a variant and share it with another class |
| 5 | Install the package on a second computer; repeat a run |
| 6 | Review the metrics and interview teachers |

Metrics, each logged locally and reported in aggregate:

- **Time to first valid measurement**: from opening the lab to a trial that passes the quality checks.
- **Setup errors**: count of failed connections, wrong module or port, and compiler errors per session.
- **Authoring completion**: share of teachers who finish and publish a variant without help.
- **Reconnect rate**: disconnections per hour of use.
- **Reproducibility**: agreement between repeated runs of the same package on different machines, within a stated tolerance.

Success criteria are set with the teachers before the pilot starts. A null result is acceptable and would be reported as it is.

## Open questions

1. **Licence**: under what terms may we use and redistribute the GLB and STL files, and the module descriptors we derive from Atech documentation?
2. **Ownership**: who owns experiment packages that teachers author using Atech modules, and may they be shared in a public library?
3. **Support**: who answers hardware and firmware questions during a pilot, and how are SDK breaking changes announced given the alpha status?
4. **Firmware**: can Atech provide, or accept contributions to, a streaming profile that sends all 64 distance zones?
5. **Branding**: may the product state compatibility with Atech modules, and under what wording?
6. **Pricing**: are education prices or kit lists available, in SEK?
