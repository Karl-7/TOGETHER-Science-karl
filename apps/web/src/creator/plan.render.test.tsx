import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plan } from '@together/labgen/plan';
import { PlanChat, type PlanChatProps } from './PlanChat';

const noop = () => {};
const kit: Plan = {
  title: 'Distance and sound',
  goal: 'Students move a hand towards the sensor and hear the pitch rise.',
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
const props = (over: Partial<PlanChatProps> = {}): PlanChatProps => ({
  turns: [
    { id: 1, role: 'teacher', text: 'Hand distance plays higher notes', state: 'done' },
    { id: 2, role: 'assistant', text: 'The distance sensor goes in port 10 and the speaker in ports 5 and 6.', state: 'done' },
  ],
  plan: kit,
  thinking: false,
  building: false,
  muted: false,
  canSpeak: true,
  onMute: noop,
  onBoard: noop,
  onOpen: noop,
  onStartOver: noop,
  ...over,
});

describe('planning conversation (render)', () => {
  it('shows the chat, the 14-port board with every module in a port, the parts with counts and Open the lab', () => {
    const html = renderToStaticMarkup(<PlanChat {...props()} />);
    expect(html).toContain('Distance and sound');
    expect(html).toContain('Open the lab');
    expect(html).toContain('Mute the voice');
    expect(html).toContain('data-role="teacher"');
    expect(html).toContain('data-role="assistant" data-state="done" lang="en-US"');
    expect(html).toContain('speaker in ports 5 and 6');
    expect(html).not.toContain('<polyline');
    expect(html).toContain('aria-label="Ports of the Atech 14-Port Board"');
    expect(html).toContain('USB-C');
    expect(html).toContain('Restart');
    expect(html).not.toContain('>Free</text>');
    expect(html).toContain('data-module="rotary_encoder"');
    expect(html).toMatch(/2×<\/span>.*Button/);
    expect(html).toContain('9 modules in 12 of 12 ports');
  });

  it('says what the children do with each input module, and nothing for the outputs', () => {
    const html = renderToStaticMarkup(<PlanChat {...props()} />);
    expect(html).toContain('What the children do');
    for (const m of ['distance_sensor', 'icm40608', 'rotary_encoder', 'button']) expect(html).toContain(`data-hand="${m}"`);
    for (const m of ['speaker', 'neopixel', 'st7735_tft']) expect(html).not.toContain(`data-hand="${m}"`);
    expect(html).toContain('it measures the distance straight above it');
  });

  it('says why the parts do not fit and offers the smallest board that does', () => {
    const html = renderToStaticMarkup(<PlanChat {...props({ plan: { ...kit, board: '4port' } })} />);
    expect(html).toContain('These parts need 12 ports and this board has 3.');
    expect(html).toContain('Use the Atech 14-Port Board');
  });

  it('waits for the first reply without a board, and cannot open a lab yet', () => {
    const html = renderToStaticMarkup(<PlanChat {...props({ plan: null, thinking: true, turns: [props().turns[0]!] })} />);
    expect(html).toContain('The lab assistant is thinking');
    expect(html).not.toContain('Ports of the');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Open the lab/);
  });
});
