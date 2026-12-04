# Teacher guide: The 64-pixel lab

## Aim

Students learn what a depth sensor measures by looking at its 64 raw zones: one distance per zone, nearest
surface wins, and some zones honestly report nothing.

## Set-up (5 min)

- Board upright on a book, sensor window square to a wall 400-800 mm away; measure that distance with a ruler.
- Find "up" on the grid: move a hand slowly over the top of the sensor and see which row responds.

## Tasks (about 10 min each)

1. **Wall and ruler.** Record 10 s. Compare the centre-zone median with the ruler. Ask: is the difference
   larger than the spread? Do corner zones read the same as the centre?
2. **Occlusion.** A box covers about half the view, 200-300 mm from the sensor. Students predict the grid by
   sketching before they look. Then: what would a sensor that reports only the nearest distance tell you?
3. **Blind spots.** Dark cloth, an angled mirror, an open doorway. Discuss why zones go blank, and why
   showing them blank is more honest than showing 0 or "far".

## What to expect

- Grid readings on a matt, light wall are usually within a few percent of the ruler, but this station's
  accuracy has not been measured yet; the class result is the evidence.
- Black fabric and angled glossy surfaces often give blank zones. Results vary with ambient light.

## Safety

The sensor's infrared emitter is a Class 1 laser product, safe in normal use.
