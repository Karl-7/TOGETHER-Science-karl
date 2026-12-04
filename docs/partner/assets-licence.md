# Licence status of Atech 3D models

Checked 2026-12-04.

## What is offered

https://atech.dev/simulations lists, under "Module files", a GLB for most modules ("the real CAD"), an STL "to print a case around" for 12 modules, and studio renders. The page text: "Every module as a 3D model (GLB, the real CAD), an STL to print a case around, and the studio render. USD for your own simulators is coming soon."

## What licence is stated

**None.** The simulations page states no licence, no permitted use and no attribution requirement for the files. Other pages checked:

- https://atech.dev/terms: Terms of Sale only (seller, prices, orders, delivery, withdrawal, faults, complaints, governing law). Section 7 calls the editor, generated firmware and build instructions "tools to help you build". Nothing about CAD, GLB or STL.
- https://atech.dev/llms.txt: calls the Python SDK open source but names no licence for hardware, editor, docs or models.
- https://pypi.org/project/atech/: the SDK is MIT licensed (version 1.0.0a16). This covers the Python package only and says nothing about model files.
- The GitHub path https://github.com/atechdotdev/python-sdk returned 404 when fetched, so the repository could not be read.
- The /privacy page was not read.

## Decision for the build

The files are free to download but without a stated licence the default position is that no reuse rights are granted. TOGETHER therefore does not bundle or redistribute the GLB or STL files and uses its own parametric geometry for scenes. Linking to the Atech page for users who want the originals is fine.

## Question for Atech

Under what licence may schools, and an educational software package, use and redistribute the GLB and STL files (for example CC BY, or permission limited to personal printing)? A written answer would let us offer accurate module models in scenes, with attribution.
