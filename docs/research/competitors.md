# Workflow comparison: classroom measurement tools

Date checked for every row: 2026-12-04. Each entry is drawn only from the vendor or project page named, fetched directly. Where a page was silent, the entry says "not stated on the page" and that is a gap in our reading, not a statement that the feature is absent. No prices were compared except where a page showed one.

## Vernier Go Direct and Graphical Analysis

Sources: https://www.vernier.com/product/graphical-analysis-pro/ and https://www.vernier.com/products/sensors/go-direct-sensors/

Graphical Analysis connects to sensors by Bluetooth or USB ("Connects to your device via Bluetooth® wireless technology or USB to start collecting data in seconds"). The Go Direct page cites "over 50 sensors". The Pro tier adds a library of "over 45 sample experiments with instructions, videos, and real data", user-defined least-squares fits and manual fits, with reliability of fitted parameters reported. Live sharing sends demonstration data to students' devices. Accessibility: "Fully compliant with WCAG 2.2 AA standard." It runs on Chromebook, Windows, macOS, iOS/iPadOS, Android and in Chrome. Pricing shown: "From $149 for a 1-year site license" (currency not stated).

Unknown from these pages: whether teachers can author new experiment definitions and share them as files, offline behaviour, and whether the analysis steps are inspectable beyond fit parameters. File export was not described.

## PASCO: SPARKvue, Capstone, code.Node, wireless sensors

Sources: https://www.pasco.com/products/software/sparkvue, https://www.pasco.com/products/software/capstone, https://www.pasco.com/products/sensors/wireless/code-node

SPARKvue lets users pick a template or build their own page; "the labs you can build are only limited by your time and creativity", and Blockly can set custom data collection. Labs can be saved as `.spklab`, exported as PNG or CSV, and shared through cloud file services or a live streaming session. It is "Compatible with all PASCO Wireless and PASPORT (wired) sensors." Analysis offers ten curve equations with goodness of fit, area, slope and prediction drawing. Version 5 adds screen reader and keyboard support, aiming at WCAG 2.2 AA. Platforms include Chromebook, iOS, Android, Windows, Mac and browser. The page says "Sparkvue is completely FREE for all users."

Capstone targets Windows and Mac, is "Compatible with all PASCO sensors", supports Blockly custom experiments and custom workbook pages, reports parameter uncertainties and weighted fits, and exports `.txt` or `.csv`. Its page does not describe a way to share experiments. Personal licence: "approx. $1 USD per year in equivalent local currency"; site pricing not shown.

code.Node has six sensors and four outputs, "USB and Bluetooth 5.1", and is programmed with Blockly "within Sparkvue or Capstone". Price: "Add to cart to request a price quote."

Unknown: offline behaviour (neither software page says), whether `.spklab` files carry a machine-checkable description of the instrument they need, and how third-party hardware is handled.

## Arduino Science Journal

Sources: https://blog.arduino.cc/2020/12/02/a-very-short-guide-to-help-you-transition-to-the-arduino-science-journal/ and the App Store listing found via search. The GitHub repository path we tried returned 404.

Arduino took over the app from Google on 11 December 2020. Experiments can be exported from Google's version and imported into Arduino's. Vernier's listing states Vernier sensors are no longer supported in Science Journal. Current status, sensor list, offline behaviour, authoring and accessibility were not confirmed from a primary page in this pass. Treat this row as incomplete.

## phyphox

Sources: https://phyphox.org/, https://phyphox.org/faq/, https://phyphox.org/wiki/index.php/Main_Page, https://phyphox.org/docs/file-format/

phyphox uses a phone's own sensors. Custom experiments are described in an XML file ("The phyphox format is based on XML"), with an input block for sensors, an analysis block for "all the math", and a views block for layout. A web editor exists. Files can be shared by "any service that allows you to transfer files". There is a Bluetooth Low Energy interface with Arduino, MicroPython and ESP32 libraries linked from the wiki. Remote control works from "any web browser", and a REST interface is documented. It runs on Android and iOS and is free to download. Licence and open-source status were not stated on the pages read.

Unknown: formal checks of units or sampling against a given instrument at authoring time, accessibility features (not covered in the FAQ), and offline behaviour in detail. Of all the tools here, phyphox is closest to portable experiment files plus an open format, so it deserves the most careful comparison.

## PhET

Source: https://phet.colorado.edu/en/about

PhET provides simulations, not instrument measurement. Simulations "can be run online or downloaded to your computer"; "All simulations are open source"; they are HTML5 with some legacy Java or Flash, and mobile apps exist. A "Studio" section offers customizable sims by trial or purchase. The page does not mention sensors, and does not describe accessibility features beyond linking to a statement.

Unknown: detail on offline access and the accessibility statement, which were links only.

## Summary table

| Tool | Custom experiment authoring | Share as file | Sensors | Analysis shown | Offline | Accessibility |
|---|---|---|---|---|---|---|
| Vernier GA | Not stated (sample library) | Not stated; live share | Go Direct, 50+ | Fits with parameter reliability | Not stated | WCAG 2.2 AA |
| PASCO SPARKvue | Yes, pages and Blockly | `.spklab`, CSV, PNG | PASCO wireless, PASPORT | 10 fits, goodness of fit | Not stated | WCAG 2.2 AA target |
| PASCO Capstone | Yes, Blockly, workbook | Not described | All PASCO | Fits with uncertainties | Not stated | Not described |
| Arduino Science Journal | Unconfirmed | Import and export from Google version | Unconfirmed | Unconfirmed | Unconfirmed | Unconfirmed |
| phyphox | Yes, XML and web editor | Yes, file transfer | Phone sensors, BLE | Analysis block in file | Not stated | Not covered |
| PhET | Customisable via Studio | Downloadable sims | None | Not applicable | Download | Statement linked |

## Where an integrated loop might add something (hypothesis)

TOGETHER links a chain: objective, checked executable protocol, real instrument, evidence-linked scene, portable package, reproducible install, kit planning. From the sources above, the individual links exist elsewhere: PASCO and phyphox both let teachers build experiments and save them; phyphox has an open file format; Vernier and PASCO publish accessibility conformance. We did not find, on these pages, a single tool that states a compile-time check of an experiment against the specific instrument's capabilities (units, sampling rate, observability), labels each plotted quantity as measured, derived or predicted, and plans which kits a school needs for a set of experiments. Absence from marketing pages is weak evidence.

The hypothesis to test is that joining these steps reduces setup errors and the time from a teacher's idea to a first valid measurement. A pilot can test it directly against a teacher's current tool, using the metrics in `docs/partner/proposal.md`. If teachers find the checks noisy or the packages no more portable than a phyphox file, the hypothesis fails and that is a useful result.
