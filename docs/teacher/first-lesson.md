# First lesson: how repeatable is the distance sensor?

Students characterise a real instrument the way an engineer would. They hold a card still at ruler-marked distances, take repeated readings, and separate two ideas that are easy to confuse: **repeatability** (do the readings agree with each other?) and **accuracy** (do they agree with the ruler?). The lesson runs on the Atech board exactly as it ships, and it is the groundwork for every other lesson that uses the sensor.

| | |
|---|---|
| Package | `engineering.repeatability-vs-distance`, in the Library as "How repeatable is the sensor at different distances?" |
| Ages | 14 to 19 |
| Duration | About 45 minutes, including 10 minutes of setup. **This is an estimate until the lesson has been trialled in a classroom.** |
| Groups | One station per group |
| Firmware | The board's stock firmware. No flashing, no code. |
| Curriculum | Proposed links to Skolverket Fysik (grundskolan 7 to 9, and Gy25), not yet reviewed by a teacher |

## Learning goals

By the end, students can:

- explain the difference between resolution, repeatability and accuracy;
- summarise repeated readings with a median and a spread (MAD) and say why those resist a few wild readings;
- read an offset (intercept) and a scale (slope) from a straight-line fit of sensor reading against ruler distance;
- report "no target" readings as a finding rather than hide them.

## Equipment

Per station:

| Item | Notes |
|---|---|
| Atech 10-port board with the Distance Sensor module | The sensor is an 8 x 8 time-of-flight module (VL53L5CX). Any port works; the reference station used port 4. |
| USB-C **data** cable | Charge-only cables cannot talk to the board. Plug straight into the computer, not through a hub. |
| A computer | Desktop Chrome or Edge connects over USB directly. Other desktop browsers connect through the local bridge (see [Connecting](#connecting)). Phones cannot connect to the board. |
| Stiff matt white card | A4 at least; A3 or a board for the 1000 mm mark. Matt, not glossy. |
| Tape measure or two metre rules | 1 mm divisions |
| Masking tape and a pen | For distance marks on the table |
| Something to hold the card upright | A clamp stand, a book end or a stack of books |

Everything on the table is ordinary classroom material. Nothing moves, heats up or needs mains power beyond the computer. The sensor measures with its own low-power infrared light, so there is nothing to see while it works.

## Setup (about 10 minutes)

1. **Zero at the window.** Tape the tape measure to the table in a straight line from the sensor. The zero of the scale must be at the front face of the sensor window, not at the edge of the board. Check from the side, eye level with the scale. Most systematic error in this lesson comes from a misplaced zero.
2. **Marks.** Put tape marks at 100, 200, 300, 500, 700 and 1000 mm.
3. **Clear view.** Tilt the sensor up about 25° so it does not see the table, and clear a cone of about 45° in front of it of hands, bags and chair legs. The sensor reports the **nearest** object anywhere in its view, so a stray hand wins over the card.
4. **Check.** With no card in front of it, the live reading should be above 1200 mm or show "no target".

## Connecting

1. Plug the board in with the data cable.
2. Open the app, go to **Library**, choose **How repeatable is the sensor at different distances?** and open it in the Lab.
3. Connect the instrument:
   - In desktop Chrome or Edge, choose **USB serial** and pick the board in the browser's port chooser.
   - In another desktop browser, start the bridge on the same computer with `python bridge/bridge.py`, then choose **Local bridge**.
4. Wait until the readiness checks pass and the station shows a reading rate. The stock firmware sends about 2 readings per second, which is what this lesson needs.

No board available? Choose **Rehearsal** to practise the whole lesson on a labelled practice signal. Rehearsal results are never measurements and are always shown as Rehearsal.

## Running the lesson

| Phase | Minutes (estimate) | What happens |
|---|---|---|
| Question and prediction | 5 | Students commit a prediction before measuring |
| Measuring | about 20 | Six distances, three trials each |
| Analysis | 10 | Medians, spread, error and the fitted line |
| Discussion | 10 | What the class found and why |

**Student prompt.** *Will the readings spread out more when the card is at 100 mm or at 1000 mm?* Students choose one of "Larger at 100 mm", "About the same" or "Larger at 1000 mm" in the app, and commit it before the first recording.

**Measuring.** At each mark:

1. Stand the card square to the sensor. Hands off.
2. Enter the ruler distance for the trial, then record for 10 seconds. At the stock rate that gives about 20 readings.
3. Lift the card away, put it back on the mark, and record again. Three trials per distance. Re-placing the card is what makes the trials independent.

**Questions for groups while they work:**

- At each distance, what is the median reading and how big is the spread (MAD)?
- What is the error, median reading minus ruler distance? Is it always the same sign?
- How many "no target" readings were there, and at which distances?

## Teacher guide

**What to look for.** Spread often changes with distance, and the offset from the ruler may not be constant. Results depend on the card, the light and the station, so the class's own numbers are the result. No expected values are given here on purpose.

**Interpreting the analysis.** The app summarises each trial with its median and MAD, averages the three trial medians at each distance, and fits a straight line of reading against ruler distance.

- **Spread** (MAD within a trial, and how far the three trial medians differ) is repeatability.
- **Error** (median reading minus ruler distance) is accuracy at that distance.
- **Intercept** is the sensor's offset in millimetres, and **slope** its scale. A perfect sensor would show 0 mm and 1.
- **"No target"** readings (the sensor's out-of-range value) are counted, reported and left out of the summaries. They are never replaced by a guess.

**Misconceptions worth surfacing.**

- "The display shows whole millimetres, so the reading is exact." Resolution is not accuracy.
- "Small spread means the reading is right." A sensor can be very repeatable and consistently off.
- "Averaging fixes everything." Averaging reduces random spread, not a constant offset.

**Discussion prompts.**

- At 1000 mm, which matters more: the spread or the offset? And at 100 mm?
- Could you correct future readings with the fitted line? Only for this card, distance range and setup.
- What about the ruler measurement itself? Reading a tape is good to about ±1 to 2 mm, plus any error in where the zero sits.

## When something goes wrong

| What you see | What to do |
|---|---|
| **USB serial** is not available in this browser | Use desktop Chrome or Edge, or start the bridge and choose **Local bridge**. |
| The board does not appear in the port chooser | Use a data cable, not a charge-only cable. Plug straight into the computer. Re-plug the board. |
| The app asks for access to the port | Choose the board in the browser's chooser and allow access. |
| The port is busy | Only one program can hold the board. Close serial monitors, other tabs using the board, and other instrument apps, then connect again. |
| No readings arriving | Unplug the board, plug it back in, and connect again. |
| Readings much shorter than the card distance | Something nearer is in view: a hand, the table edge, a bag. Tilt the sensor up and clear the cone. |
| Many "no target" readings at 1000 mm | Use a larger matt card, or note it. A dropout at long range is a finding worth recording, not a failure. |
| The reading rate is below 2 per second | Check that the board runs its stock firmware and that nothing else is reading from it. |
| No board at all | Run the lesson in **Rehearsal**. Tell students that the data is a practice signal, not a measurement. |

## Keeping and sharing the results

- **The class's data.** In the Lab notebook, export the trials as JSON (the full run record, with the source label and station on every trial) or as CSV (one row per reading) for a spreadsheet.
- **The lesson itself.** In the Library, download the experiment as a `.tgpkg` package. Another teacher installs it by dropping the file onto their Library page, and it runs the same way on their station. From a terminal, `npm run exp:pack -- engineering.repeatability-vs-distance` produces the same package.
- **Your own version.** Fork the lesson in the Library to change the distances, the target or the question. A ready-made example is "Does a dark target change the sensor's readings?", which changes only the card to matt black. A fork starts as a draft and keeps a link to the lesson it came from.

## Next lesson from the same kit

**The 64-pixel lab: what can a depth sensor see?** uses the same board and sensor to show all 64 zones at once: occlusion, blind spots and what a single-number sensor misses. It needs a streaming firmware profile that has not yet been validated on a board, so it runs as Rehearsal until then.
