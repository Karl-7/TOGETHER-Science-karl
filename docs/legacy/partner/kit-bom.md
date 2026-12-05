# Kit bill of materials (published Atech prices only)

Re-checked on 5 December 2026 against https://atech.dev/modules (no prices shown), https://atech.dev/llms.txt (module prices, USD) and https://atech.dev/buy (starter kits, USD). Prices matched the first check on 4 December. **No SEK prices are published** on any page read, so every SEK cell is `unknown`. The buy page states that its prices include VAT; llms.txt does not say. Kit prices were marked "Christmas Sale" on both dates and will change.

## The pilot station

This is the equipment the first lesson uses, and the only configuration with measured evidence in this repository.

| Item | Detail | Price USD | Price SEK |
|---|---|---|---|
| 10-Port Motherboard | ESP32-S3, "10 (9 usable)" ports, 40 x 60 mm (atech.dev/modules) | unknown | unknown |
| Distance Sensor | VL53L5CX, 8 x 8 zones, "up to 400cm range" (atech.dev/modules); used in port 4 | 19 | unknown |
| USB-C data cable | Atech's docs note that charge-only cables cannot program the board | not an Atech line item | unknown |
| Computer | Desktop Chromium browser for Web Serial, or any browser with the local bridge | school's own | |
| Target and reference | Stiff matt white card (A4 or larger), tape measure, masking tape | school's own | |

The board and Distance Sensor were confirmed on a real station, where the stock firmware delivered the nearest distance at 2.00 Hz ([evidence/conformance](../../../evidence/conformance/2026-12-04-distance-min-static.json)). Lesson 2 uses the same station with the `stream-tof` firmware profile, which has not yet run on a board.

## Modules

| Module | Interface | Ports | Price USD (llms.txt) | Price SEK | Status in our registry |
|---|---|---|---|---|---|
| Distance Sensor (8x8 ToF) | I2C | 1 | 19 | unknown | tested |
| Orientation Sensor (6-axis IMU) | I2C | 1 | 19 | unknown | documented, untested |
| Temperature and Humidity | I2C | 1 | 19 | unknown | documented, untested |
| Air Quality (CO2) | I2C | 1 | 49 | unknown | documented, untested |
| Soil Sensor | I2C | 1 | 19 | unknown | documented, untested |
| Knob (rotary encoder) | Digital | 2 | 19 | unknown | documented, untested |
| Button | Digital | 1 | 12 | unknown | documented, untested |
| LED Grid (3x3) | Digital | 1 | 12 | unknown | documented, untested |
| Microphone | I2S | 2 | 25 | unknown | documented, untested |
| DC Motor | Digital | 1 | 19 | unknown | not described |
| Color Display (160x80) | Digital | 2 | 19 | unknown | not described |
| Big Screen (320x240) | Digital | 2 | 25 | unknown | not described |
| Speaker | I2S | 2 | 25 | unknown | not described |
| Camera (OV5640) | SPI | 2 | 49 | unknown | not described |
| microSD Card | SPI | 2 | 12 | unknown | not described |

"Tested" means verified on a real board with measured evidence. "Documented, untested" means a descriptor in `registry/modules` built from the vendor's documentation, which experiments may plan against but which carries no measured rate. "Not described" means no descriptor yet; adding one is covered in [extension-guide.md](extension-guide.md).

## Boards

| Item | Detail | Price USD | Price SEK |
|---|---|---|---|
| 10-Port Motherboard | ESP32-S3, 10 ports (9 usable) | unknown | unknown |
| 14-Port Motherboard | ESP32, 14 ports | unknown | unknown |

Atech's docs and llms.txt describe a board with 12 module ports (1 to 7, 9 to 11, 13 to 14), with port 8 as USB-C and port 12 as reset. That matches a 14-position layout with two positions reserved. Any kit plan should state which board it assumes.

## Starter kits (https://atech.dev/buy)

| Kit | Contents stated | Sale price USD | Struck-through price USD |
|---|---|---|---|
| Small Kit | 10 modules | 69 | 99 |
| Big Kit | 20 modules | 111 | 159 |
| Chunky Kit | 30 modules | 309 | 399 |

Which modules and which board each kit contains is not listed in the page text, so we cannot say whether a starter kit includes a Distance Sensor. "Free international shipping" applies to orders over $250.

## Rules for the planner

Board prices, kit contents and SEK prices are unknown, so the Kits space shows `unknown` for them and never estimates or sums an unknown price into a total. USD figures are shown with their source and date.
