# Contributing

Thank you for helping. The short version: branch, change, check, open a pull request.

## Workflow

1. Create a branch from `main`: `git switch -c feat/short-description`.
2. Make a focused change with small conventional commits (`feat:`, `fix:`, `docs:`, `test:`).
3. Run the checks:
   ```bash
   npm run typecheck
   npm test
   npm run lab:validate   # when you touched labs/
   npm run build          # before a larger change
   ```
4. Open a pull request describing what changed and why. Include a screenshot for any visible change, checked at phone width (390 px).

## Adding a lab

Labs are JSON files in `labs/`. Run `npm run lab:new -- <id> "<title>"`, edit the file, run `npm run lab:validate`, and commit it. It then appears in Community as Featured. See [docs/CREATING_LABS.md](docs/CREATING_LABS.md).

## Adding a sensor

A sensor touches the bridge, the registry, the input layer and the LabSpec input kinds. The step-by-step guide with file paths is [docs/SENSORS.md](docs/SENSORS.md). Real readings must never be invented: simulated samples are ignored, not shown as the kit.

## Notes

- `packages/protocol` changes are additive only; regenerate schemas with `node --import tsx scripts/gen-schema.mjs`.
- `api/_lib` is generated. Edit the sources in `packages/` and rebuild.
- Never commit secrets. Server keys live in `.env` files that stay local.
