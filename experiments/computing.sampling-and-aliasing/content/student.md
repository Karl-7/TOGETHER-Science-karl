# How slowly can you sample before the data lies?

## Predict

The bob passes the sensor about 1.4 times per second. If you only take **2 samples per second**, what
frequency will the spectrum show?

## Do

1. Look at the full-rate recording. Find the period and the spectrum peak. Is the peak at 1/T or at 2/T? Why?
2. Look at the same swing sampled at 4 Hz, then 2 Hz, then 1 Hz.
3. For each rate, write down the period, its spread, and the spectrum peak.

## Check

- Work out |f − fs| for fs = 2 Hz and |f − fs| for fs = 1 Hz, with f = the pass frequency. Do they match the peaks?
- At which rate does the period first go wrong?

## Think

- At 2 Hz the period can have a small spread and still be wrong. Why is that dangerous?
- What is the slowest rate you would trust for this pendulum, and why?
