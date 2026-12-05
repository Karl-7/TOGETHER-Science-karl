import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plan } from '@together/labgen/plan';
import { PlanView } from './PlanView';

const noop = () => {};
const kit: Plan = {
  title: 'Distance and sound',
  goal: 'Students move a hand towards the sensor and hear the pitch rise.',
  flow: {
    nodes: [
      { id: 'n1', text: 'Start', kind: 'start' },
      { id: 'n2', text: 'Move your hand towards the sensor', kind: 'do' },
      { id: 'n3', text: 'The sensor measures the distance', kind: 'sense' },
      { id: 'n4', text: 'The speaker plays a higher note', kind: 'show' },
      { id: 'n5', text: 'Closer than 10 cm?', kind: 'decide' },
      { id: 'n6', text: 'Write down the result', kind: 'end' },
    ],
    edges: [
      { from: 'n1', to: 'n2' },
      { from: 'n2', to: 'n3' },
      { from: 'n3', to: 'n4' },
      { from: 'n4', to: 'n5' },
      { from: 'n5', to: 'n2', label: 'no' },
      { from: 'n5', to: 'n6', label: 'yes' },
    ],
  },
  parts: [
    { module: 'button', purpose: 'Start' },
    { module: 'button', purpose: 'Stop' },
    { module: 'rotary_encoder', purpose: 'Pick the scale' },
    { module: 'st7735_tft', purpose: 'Shows the distance' },
    { module: 'distance_sensor', purpose: 'Measures the hand' },
    { module: 'speaker', purpose: 'Plays the note' },
    { module: 'icm40608', purpose: 'Notices a bump' },
    { module: 'neopixel', purpose: 'Near light' },
    { module: 'neopixel', purpose: 'Far light' },
  ],
};

describe('plan view (render)', () => {
  it('draws the flowchart, the 14-port board with every module in a port, and the parts with counts', () => {
    const html = renderToStaticMarkup(<PlanView plan={kit} onBoard={noop} onBuild={noop} onStartOver={noop} />);
    expect(html).toContain('Distance and sound');
    expect(html).toContain('Build it');
    expect(html).toContain('aria-label="Flowchart of the experiment"');
    expect(html).toContain('Move your hand towards');
    expect(html).toContain('>no</text>');
    expect(html).toContain('aria-label="Ports of the Atech 14-Port Board"');
    expect(html).toContain('USB-C');
    expect(html).toContain('Restart');
    expect(html).not.toContain('>Free</text>');
    expect(html).toContain('data-module="rotary_encoder"');
    expect(html).toMatch(/2×<\/span>.*Button/);
    expect(html).toContain('9 modules in 12 of 12 ports');
  });

  it('says why the parts do not fit and offers the smallest board that does', () => {
    const html = renderToStaticMarkup(<PlanView plan={{ ...kit, board: '4port' }} onBoard={noop} onBuild={noop} onStartOver={noop} />);
    expect(html).toContain('These parts need 12 ports and this board has 3.');
    expect(html).toContain('Use the Atech 14-Port Board');
  });
});
