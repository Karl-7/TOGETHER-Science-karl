# Kit bill of materials (published Atech prices only)

Checked 2026-12-04. Sources: https://atech.dev/modules (lists 20 items, no prices shown), https://atech.dev/llms.txt (module price table, USD), https://atech.dev/buy (starter kits, USD). **No SEK prices are published** on any page read, so every SEK cell is `unknown`. Prices on the buy page include VAT per the page; whether llms.txt prices include VAT is not stated. The kit prices were Christmas sale prices on the check date and will change.

## Modules

| Module | Interface | Ports | Price USD (llms.txt) | Price SEK |
|---|---|---|---|---|
| Distance Sensor (8x8 ToF, up to 400 cm) | I2C | 1 | 19 | unknown |
| Orientation Sensor (6-axis IMU) | I2C | 1 | 19 | unknown |
| Temperature and Humidity | I2C | 1 | 19 | unknown |
| Air Quality (CO2) | I2C | 1 | 49 | unknown |
| Soil Sensor | I2C | 1 | 19 | unknown |
| Knob (rotary encoder) | Digital | 2 | 19 | unknown |
| Button | Digital | 1 | 12 | unknown |
| LED Grid (3x3) | Digital | 1 | 12 | unknown |
| DC Motor | Digital | 1 | 19 | unknown |
| Color Display (160x80) | Digital | 2 | 19 | unknown |
| Big Screen (320x240) | Digital | 2 | 25 | unknown |
| Speaker | I2S | 2 | 25 | unknown |
| Microphone | I2S | 2 | 25 | unknown |
| Camera (OV5640) | SPI | 2 | 49 | unknown |
| microSD Card | SPI | 2 | 12 | unknown |
| Load Cell | not listed | not listed | unknown (listed "coming soon" on /modules) | unknown |
| Robot Arm Integrator | not listed | not listed | unknown (on /modules; not in the llms.txt table) | unknown |
| Power Jack | not listed | not listed | unknown | unknown |
| USB-C | not listed | not listed | unknown | unknown |

Note: /modules names the Big Screen at 2.0 inch and the Screen at 1.8 inch, while llms.txt describes a 160x80 color display. Treat the two as the same product line until confirmed.

## Boards

| Item | Price USD | Price SEK |
|---|---|---|
| 10-Port Motherboard (40 x 60 mm, nine modules) | unknown | unknown |
| 14-Port Motherboard | unknown | unknown |
| Small 8-Port Board, Tiny 4-Port Board | unknown | unknown |

The llms.txt page says "The board has 12 module ports", which disagrees with the 10 and 14 port boards on /modules. Port count per board needs confirming before any kit plan relies on it.

## Starter kits (https://atech.dev/buy)

| Kit | Contents stated | Sale price USD | Struck-through price USD |
|---|---|---|---|
| Small Kit | 10 modules | 69 | 99 |
| Big Kit | 20 modules | 111 | 159 |
| Chunky Kit | 30 modules | 309 | 399 |

Which modules each kit contains was not listed in the text read. "Free international shipping on orders over $250." Big Kit in-stock modules ship first; special modules ship in January.

## Gaps for the planner

Module lists per kit, board prices and SEK prices are all unknown, so any cost the Kits space shows must display `unknown` for those and must not estimate. USD figures can be shown with their source and date.
