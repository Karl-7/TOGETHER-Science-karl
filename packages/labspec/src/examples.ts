/** Reference labs: complete, valid specs that show what the format can do. */
import type { LabSpec } from './types';

const pendulum: LabSpec = {
  version: 1,
  id: 'pendulum-length-and-period',
  title: 'Pendulum length and period',
  summary: 'Move your hand to change the length of a pendulum and see how its swing time follows the square root of that length.',
  topic: 'forces',
  input: { kind: 'distance', label: 'Hand distance', min: 5, max: 60, unit: 'cm' },
  controls: [
    { id: 'amplitude', label: 'Release angle', min: 5, max: 40, step: 1, value: 20, unit: 'deg' },
    { id: 'g', label: 'Gravity', min: 1.6, max: 24.8, step: 0.1, value: 9.8, unit: 'm/s²' },
  ],
  variables: [
    { id: 'L', label: 'Length', expr: 'lerp(0.2, 1.5, clamp((input - 5) / 55, 0, 1))', unit: 'm' },
    { id: 'period', label: 'Period', expr: '2 * pi * sqrt(L / g)', unit: 's' },
    { id: 'theta', expr: 'amplitude * pi / 180 * cos(2 * pi * t / period)' },
    { id: 'rodPx', expr: 'L * 34' },
    { id: 'bobX', expr: '50 + rodPx * sin(theta)' },
    { id: 'bobY', expr: '6 + rodPx * cos(theta)' },
  ],
  scene: {
    background: 'lab',
    objects: [
      { type: 'body', shape: 'rect', x: '50', y: '5', w: '24', h: '1.6', color: 'slate' },
      { type: 'line', x1: '50', y1: '6', x2: '50', y2: '6 + rodPx', color: '#3a4250', width: '0.15' },
      { type: 'trail', x: 'bobX', y: 'bobY', color: 'amber' },
      { type: 'line', x1: '50', y1: '6', x2: 'bobX', y2: 'bobY', color: 'silver', width: '0.35' },
      { type: 'body', shape: 'circle', x: 'bobX', y: 'bobY', w: '5', h: '5', color: 'copper', label: 'Bob' },
      { type: 'gauge', value: 'period', min: 0, max: 6, label: 'Period (s)', x: '86', y: '14' },
    ],
  },
  readouts: [
    { label: 'Length', expr: 'L', unit: 'm', digits: 2 },
    { label: 'Period', expr: 'period', unit: 's', digits: 2 },
    { label: 'Frequency', expr: '1 / period', unit: 'Hz', digits: 2 },
  ],
  board: { lights: { level: 'abs(theta) / (amplitude * pi / 180)', color: 'copper' }, beepWhen: 'theta > 0', screen: { title: 'Pendulum', readout: 1 } },
  why: 'For small swings, a pendulum\'s period is T = 2π√(L/g). It depends on the length and on gravity, not on the mass of the bob. Because of the square root, making the pendulum four times longer only doubles the time for one swing. Try lowering gravity to the Moon\'s value of 1.6 m/s² and the same pendulum swings about two and a half times slower.',
  facts: [
    { text: 'A pendulum about 0.994 m long has a period of almost exactly 2 seconds, which is why it is called a seconds pendulum.' },
    { text: 'Standard gravity is defined as 9.80665 m/s²; the Moon\'s surface gravity is about 1.62 m/s².' },
    { text: 'The small-angle formula stays within about 1% of the true period for release angles up to roughly 23 degrees.' },
  ],
};

const standingWave: LabSpec = {
  version: 1,
  id: 'standing-wave-on-a-string',
  title: 'Standing waves on a string',
  summary: 'Make sound to set a stretched string vibrating, then change the harmonic and tension to see how nodes and pitch change.',
  topic: 'waves',
  input: { kind: 'sound', label: 'Sound level', min: 30, max: 90, unit: 'dB' },
  controls: [
    { id: 'n', label: 'Harmonic', min: 1, max: 6, step: 1, value: 2 },
    { id: 'tension', label: 'String tension', min: 20, max: 120, step: 1, value: 70, unit: 'N' },
  ],
  variables: [
    { id: 'lengthM', label: 'String length', expr: '0.65', unit: 'm' },
    { id: 'mu', label: 'Linear density', expr: '0.0004', unit: 'kg/m' },
    { id: 'waveSpeed', label: 'Wave speed', expr: 'sqrt(tension / mu)', unit: 'm/s' },
    { id: 'freq', label: 'Frequency', expr: 'n * waveSpeed / (2 * lengthM)', unit: 'Hz' },
    { id: 'drive', expr: 'clamp((input - 30) / 60, 0, 1)' },
    { id: 'envelope', expr: '1 + drive * 10' },
    { id: 'shown', expr: 'envelope * sin(2 * pi * 1.2 * sqrt(n) * t)' },
  ],
  scene: {
    background: 'dark',
    objects: [
      { type: 'wave', amplitude: 'envelope', wavelength: '200 / n', speed: '0', y: '31', color: '#2b3a4a' },
      { type: 'wave', amplitude: '-envelope', wavelength: '200 / n', speed: '0', y: '31', color: '#2b3a4a' },
      { type: 'wave', amplitude: 'shown', wavelength: '200 / n', speed: '0', y: '31', color: 'cyan' },
      { type: 'body', shape: 'rect', x: '1', y: '31', w: '2', h: '14', color: 'silver', label: 'Bridge' },
      { type: 'body', shape: 'rect', x: '99', y: '31', w: '2', h: '14', color: 'silver', label: 'Nut' },
      { type: 'gauge', value: 'freq', min: 0, max: 2500, label: 'Pitch (Hz)', x: '86', y: '10' },
    ],
  },
  readouts: [
    { label: 'Frequency', expr: 'freq', unit: 'Hz', digits: 0 },
    { label: 'Wavelength', expr: '2 * lengthM / n', unit: 'm', digits: 3 },
    { label: 'Wave speed', expr: 'waveSpeed', unit: 'm/s', digits: 0 },
    { label: 'Nodes', expr: 'n + 1', digits: 0 },
  ],
  board: { lights: { level: 'drive', color: 'violet' }, tone: 'drive > 0 ? freq : 0', screen: { title: 'Standing wave', readout: 0 } },
  why: 'A string fixed at both ends can only vibrate in patterns that fit a whole number of half-wavelengths between its ends. These standing waves have still points, called nodes, and the n-th harmonic has n + 1 of them. Its frequency is f = (n / 2L)·√(T/μ): tighter strings and higher harmonics sound higher. The motion is slowed down here so you can see it; the real string vibrates hundreds of times per second.',
  facts: [
    { text: 'The speed of a wave on a stretched string is √(T/μ), where T is the tension and μ the mass per unit length.' },
    { text: 'The open high E string of a guitar in standard tuning vibrates at about 329.6 Hz.' },
    { text: 'Doubling the tension raises the pitch by a factor of √2, a little under six semitones.' },
  ],
};

const photosynthesis: LabSpec = {
  version: 1,
  id: 'light-and-photosynthesis',
  title: 'Light and photosynthesis',
  summary: 'Change the light reaching a pondweed and watch the oxygen bubbles it releases speed up and level off.',
  topic: 'life',
  input: { kind: 'light', label: 'Light level', min: 0, max: 2000, unit: 'lux' },
  controls: [
    { id: 'temp', label: 'Water temperature', min: 5, max: 40, step: 1, value: 22, unit: '°C' },
    { id: 'co2', label: 'Dissolved CO₂', min: 0.2, max: 2, step: 0.1, value: 1, unit: 'x' },
  ],
  variables: [
    { id: 'lightK', label: 'Half-saturation light', expr: '350', unit: 'lux' },
    { id: 'lightFactor', expr: 'input / (input + lightK)' },
    { id: 'tempFactor', expr: 'exp(-((temp - 25) / 9) ^ 2)' },
    { id: 'co2Factor', expr: 'co2 / (co2 + 0.4)' },
    { id: 'rate', label: 'Relative rate', expr: 'lightFactor * tempFactor * co2Factor * 1.4' },
    { id: 'bubbles', label: 'Bubbles per minute', expr: 'round(45 * rate)' },
    { id: 'glow', expr: 'clamp(input / 2000, 0, 1)' },
  ],
  scene: {
    background: 'water',
    objects: [
      { type: 'field', kind: 'lines', source: ['50', '2'], strength: 'glow', color: 'amber' },
      { type: 'body', shape: 'rect', x: '50', y: '3', w: '18', h: '3', color: '#2d3340', label: 'Lamp' },
      { type: 'body', shape: 'rect', x: '50', y: '5', w: '14', h: '0.8', color: 'yellow' },
      { type: 'liquid', level: '0.72', color: 'water', x: '26', w: '48' },
      { type: 'line', x1: '50', y1: '62', x2: '50', y2: '30', color: 'leaf', width: '0.8' },
      { type: 'body', shape: 'circle', x: '45.5', y: '50', w: '7', h: '3', color: 'leaf' },
      { type: 'body', shape: 'circle', x: '54.5', y: '44', w: '7', h: '3', color: 'leaf' },
      { type: 'body', shape: 'circle', x: '45.5', y: '38', w: '7', h: '3', color: 'leaf' },
      { type: 'body', shape: 'circle', x: '54', y: '32', w: '6', h: '2.6', color: 'green' },
      { type: 'particles', count: 60, speed: '1 + rate * 9', spread: '0.25', color: 'white', region: ['46', '18', '8', '12'] },
      { type: 'gauge', value: 'bubbles', min: 0, max: 60, label: 'O₂ bubbles / min', x: '86', y: '14' },
    ],
  },
  readouts: [
    { label: 'Light', expr: 'input', unit: 'lux', digits: 0 },
    { label: 'Oxygen bubbles', expr: 'bubbles', unit: '/min', digits: 0 },
    { label: 'Light-limited share', expr: 'lightFactor * 100', unit: '%', digits: 0 },
  ],
  why: 'In the light reactions of photosynthesis, chloroplasts use light energy to split water, releasing oxygen that rises as bubbles from the cut stem of a pondweed. More light means faster bubbling, but only up to a point: once the light reactions keep up, carbon dioxide supply or temperature becomes the limiting factor and the rate levels off. Raise the CO₂ or bring the water nearer 25 °C and the plateau rises.',
  facts: [
    { text: 'The oxygen released by photosynthesis comes from water molecules, not from carbon dioxide.' },
    { text: 'Counting bubbles from Elodea pondweed under a lamp is a classic way to measure the rate of photosynthesis.' },
    { text: 'Bright sunlight can exceed 100,000 lux, while a well-lit office is around 500 lux.' },
  ],
};

export const EXAMPLE_LABS: readonly LabSpec[] = [pendulum, standingWave, photosynthesis];
