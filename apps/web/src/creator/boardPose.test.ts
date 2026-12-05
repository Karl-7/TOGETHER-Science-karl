import { describe, expect, it } from 'vitest';
import { ATECH_MODULES, BOARDS, assignPorts, boardById } from '@together/labgen/plan';
import { boardShape, handAction, modulePoses, PITCH_X, PITCH_Z } from './boardPose';
import { creatorMessages } from './messages';

const b14 = boardById('14port')!;

describe('3D board layout', () => {
  it('draws the 14-port board at the size of the render, every layout cell on it', () => {
    const s = boardShape(b14);
    expect(s.length).toBeCloseTo(142);
    expect(s.width).toBeCloseTo(72);
    for (const b of BOARDS) {
      const shape = boardShape(b);
      const cells = b.layout.flat().filter(Boolean);
      expect([...shape.cells.keys()].sort()).toEqual([...cells].sort());
      for (const { x, z } of shape.cells.values()) {
        expect(Math.abs(x)).toBeLessThan(shape.length / 2);
        expect(Math.abs(z)).toBeLessThan(shape.width / 2);
      }
    }
  });

  it('puts a 2-port module between its ports, long side along them, overhang toward the nearer edge', () => {
    const ports = assignPorts('14port', [{ module: 'rotary_encoder' }, { module: 'button' }]);
    const [knob, button] = modulePoses(b14, ports);
    const s = boardShape(b14);
    const [a, b] = knob!.ports.map((p) => s.cells.get(p.replace('port_', ''))!);
    expect(knob!.x).toBeCloseTo((a!.x + b!.x) / 2);
    expect(knob!.z).toBeCloseTo((a!.z + b!.z) / 2);
    expect(knob!.size[0]).toBeCloseTo(2 * 20 + (PITCH_X - 20));
    // ports 1+2 are on the +z row: the model's -z side turns to +z
    expect(knob!.ports).toEqual(['port_1', 'port_2']);
    expect(Math.abs(knob!.ry)).toBeCloseTo(Math.PI);
    expect(button!.size[0]).toBe(20);
  });

  it('turns a 1-port module at the end of the middle row toward that end', () => {
    const s = boardShape(b14);
    const end = s.cells.get('7')!;
    expect(end.z).toBe(0);
    const all = assignPorts('14port', Array.from({ length: 12 }, () => ({ module: 'button' })));
    const at7 = modulePoses(b14, all).find((p) => p.ports[0] === 'port_7')!;
    // native -z goes to -x: rotateY(t) takes (0,0,-1) to (-sin t, -cos t)
    expect(-Math.sin(at7.ry)).toBeCloseTo(Math.sign(end.x));
    expect(-Math.cos(at7.ry)).toBeCloseTo(0);
    expect(PITCH_Z).toBeGreaterThan(20);
  });

  it('has no poses when the parts do not fit', () => {
    expect(modulePoses(boardById('4port')!, assignPorts('4port', [{ module: 'speaker' }, { module: 'speaker' }]))).toEqual([]);
  });

  it('says what the hands do for every input module, in English and Swedish, and nothing for outputs', () => {
    const inputs = ATECH_MODULES.filter((m) => handAction(m.id));
    expect(inputs.map((m) => m.id)).toEqual(expect.arrayContaining(['distance_sensor', 'icm40608', 'microphone', 'rotary_encoder', 'button']));
    for (const m of inputs) {
      expect((creatorMessages.en as Record<string, string>)[`use.${m.id}`], m.id).toBeTruthy();
      expect((creatorMessages.sv as Record<string, string>)[`use.${m.id}`], m.id).toBeTruthy();
    }
    for (const id of ['speaker', 'neopixel', 'dc_motor', 'st7735_tft']) expect(handAction(id)).toBeNull();
  });
});
