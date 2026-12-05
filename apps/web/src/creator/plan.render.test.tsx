import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Plan } from '@together/labgen/plan';
import { PlanChat, type PlanChatProps } from './PlanChat';
import { QualityPanel } from './QualityPanel';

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

  it('draws the staged experiment from the side above the board, with the same in words; no stage, no drawing', () => {
    const none = renderToStaticMarkup(<PlanChat {...props()} />);
    expect(none).not.toContain('pv-stage');
    expect(none).not.toContain('The experiment');
    const plan: Plan = {
      ...kit,
      stage: { module: 'distance_sensor', board: 'upright', motion: 'approach', amount: 25, props: [{ prop: 'wall', size: 250, distance: 40 }, { prop: 'flask', size: 15, distance: 5 }] },
    };
    const html = renderToStaticMarkup(<PlanChat {...props({ plan })} />);
    expect(html).toContain('The experiment');
    expect(html).toContain('data-stage="upright"');
    expect(html).toContain(
      'The board stands on its edge, its modules facing sideways. It moves 25 cm toward a wall and back. With a wall 40 cm from the Distance Sensor, a flask (drawn by the app).',
    );
    expect(html.indexOf('pv-stage')).toBeLessThan(html.indexOf('Ports of the'));
    // The side view: the wall solid, the flask dashed and tagged as drawn, the sensor marked, its beam and distance.
    expect(html).toContain('class="st-svg"');
    expect(html).toMatch(/class="st-prop" data-prop="wall"/);
    expect(html).toMatch(/class="st-prop is-drawn" data-prop="flask"/);
    expect(html).toContain('A flask (drawn by the app)');
    expect(html).toMatch(/class="st-mod is-sensing"[^>]*data-module="distance_sensor"/);
    expect(html).toContain('class="st-beam"');
    expect(html).toContain('>40 cm</text>');
    // The motion: a faint copy at its far end, an arrow, and keyframes that stop under reduced motion.
    expect(html).toContain('class="st-ghost"');
    expect(html).toContain('class="st-arrow"');
    expect(html).toMatch(/@media \(prefers-reduced-motion:reduce\)/);
    // The pause toggle waits until the page knows motion is welcome.
    expect(html).not.toContain('Stop the motion');
  });

  it('shows the rendered titration film in place of the drawing once the teacher names NaOH and HCl', () => {
    const plan: Plan = {
      ...kit,
      stage: { module: 'distance_sensor', board: 'upright', motion: 'approach', amount: 25, props: [{ prop: 'flask', size: 15, distance: 5 }] },
    };
    const turns: PlanChatProps['turns'] = [
      { id: 1, role: 'teacher', text: 'Neutralise HCl with NaOH and watch the indicator', state: 'done' },
      { id: 2, role: 'assistant', text: 'A colour sensor watches the flask.', state: 'done' },
    ];
    const html = renderToStaticMarkup(<PlanChat {...props({ plan, turns })} />);
    expect(html).toContain('<video');
    expect(html).toContain('src="/media/titration.mp4"');
    expect(html).toContain('poster="/media/titration-poster.jpg"');
    expect(html).not.toContain('data-stage="upright"');
    // Only the teacher's words and the plan count: the assistant naming both does not.
    const said = renderToStaticMarkup(
      <PlanChat {...props({ plan, turns: [turns[1]!, { id: 3, role: 'assistant', text: 'NaOH and HCl', state: 'done' }] })} />,
    );
    expect(said).not.toContain('<video');
    expect(said).toContain('data-stage="upright"');
  });

  it('waits for the first reply without a board, and cannot open a lab yet', () => {
    const html = renderToStaticMarkup(<PlanChat {...props({ plan: null, thinking: true, turns: [props().turns[0]!] })} />);
    expect(html).toContain('The lab assistant is thinking');
    expect(html).not.toContain('Ports of the');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Open the lab/);
  });
});

describe('Lab Standard line', () => {
  const report = {
    score: 0.5,
    checks: [
      { id: 'moves', label: 'Something moves', passed: true },
      { id: 'labels', label: 'Labels fit', passed: false },
    ],
    issues: [],
  };

  it('shows the count of checks passed, the list on request, and what a repair fixed', () => {
    const closed = renderToStaticMarkup(<QualityPanel report={report} />);
    expect(closed).toContain('Lab Standard');
    expect(closed).toContain('1/2');
    expect(closed).toContain('aria-expanded="false"');
    expect(closed).not.toContain('Labels fit');
    const first = { ...report, issues: [{ code: 'a', severity: 'error', path: 'x', message: 'a' }, { code: 'b', severity: 'error', path: 'y', message: 'b' }] };
    const open = renderToStaticMarkup(<QualityPanel report={report} first={first} defaultOpen />);
    expect(open).toContain('Labels fit');
    expect(open).toContain('Not passed');
    expect(open).toContain('Fixed 2 issues');
  });
});
