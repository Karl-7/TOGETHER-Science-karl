import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LessonPanel, PredictPanel, RotationPanel, TurnsPanel } from './index';
import { lessonMessages } from './messages';
import data from '../data/handson.json';
import type { LessonPreset } from './types';

const render = (el: JSX.Element) => renderToStaticMarkup(el);
const presets = data.presets as unknown as LessonPreset[];
const plain = presets.find((p) => !p.design && (p.reagents?.length ?? 0) > 0)!;
const designed = presets.find((p) => p.design)!;

describe('lesson components (static render)', () => {
  it('shows a lesson with its set-up, steps, science and reagent colours', () => {
    const html = render(<LessonPanel preset={plain} />);
    expect(html).toContain(plain.title);
    expect(html).toContain(plain.setup![0]!.replace(/"/g, '&quot;'));
    expect(html).toContain('The science');
    for (const r of plain.reagents!) {
      expect(html).toContain(r.name);
      expect(html).toContain(r.flame_color ?? r.color!);
    }
    expect(html).not.toContain('Each step beside');
  });

  it('shows each step of a designed lesson beside the real lab and the board channels', () => {
    const html = render(<LessonPanel preset={designed} />);
    expect(html).toContain('Each step beside the real lab and the board');
    expect(html).toContain(designed.design!.steps[0]!.real.replace(/"/g, '&quot;'));
    expect(html).toContain('<b>Page</b>');
  });

  it('asks for a prediction with the unit and keeps Record disabled until it is locked', () => {
    const html = render(<PredictPanel predict={{ ask: 'How long?', read: 'Period T', unit: 's' }} read={() => undefined} />);
    expect(html).toContain('How long?');
    expect(html).toContain('Lock in my prediction');
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Record this trial/);
  });

  it('starts the turns panel empty and the rotation panel without a table', () => {
    expect(render(<TurnsPanel />)).toContain('Names in the group');
    const html = render(<RotationPanel />);
    expect(html).toContain('Children in the class');
    expect(html).not.toContain('<table');
  });
});

describe('lesson text', () => {
  it('has the same keys in every locale', () => {
    expect(Object.keys(lessonMessages.sv).sort()).toEqual(Object.keys(lessonMessages.en).sort());
  });
});
