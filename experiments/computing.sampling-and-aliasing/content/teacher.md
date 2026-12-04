# Teacher guide: How slowly can you sample before the data lies?

## Aim

Students see aliasing on a real, slow, visible signal instead of in an abstract diagram. The pendulum is
recorded once; everything else happens in software on that one recording, so differences between rates come
only from the sampling.

## Before the lesson

Set up the pendulum from `mechanics.pendulum-period` at L = 0.50 m. Record one 40 s trial (or reuse a good
trial from that experiment at 0.50 m).

## Running it (30 min)

1. Full rate: period and spectrum. Make sure students notice the spectrum peak is at about 1.41 Hz = 2/T.
2. Ask for a prediction for 2 Hz before showing it.
3. Step through 4, 2, 1 Hz. At 2 Hz the period is roughly twice too long with a small spread, and the
   spectrum peak sits near 0.6 Hz.
4. Students check the 2 Hz and 1 Hz peaks against |f − k·fs|.

## Discussion

- Precision is not accuracy: the aliased period can have a small spread.
- Where this matters: wheels in films, flicker in LED lighting on camera, and any slow data logger.
- The minimum rate depends on what you need: the frequency alone (Nyquist) or every short event.
