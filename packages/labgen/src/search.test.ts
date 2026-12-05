import { describe, expect, it } from 'vitest';
import { MAX_SOURCES, pickSources, sourceTier } from './search';

const r = (url: string, title: unknown = 'A proper page title', content = 'text') => ({ url, title, content });

describe('sourceTier', () => {
  it('ranks reference sites, then university and government sites, and excludes social and Q&A sites', () => {
    expect(sourceTier('https://en.wikipedia.org/wiki/Pendulum')).toBe(0);
    expect(sourceTier('https://www.britannica.com/science/pendulum')).toBe(0);
    expect(sourceTier('https://www.grc.nasa.gov/www/k-12/')).toBe(0);
    expect(sourceTier('https://van.physics.illinois.edu/ask/listing/183')).toBe(1);
    expect(sourceTier('https://www.ox.ac.uk/physics')).toBe(1);
    expect(sourceTier('https://www.cabq.gov/balloon.pdf')).toBe(1);
    expect(sourceTier('https://someblog.example/ramp')).toBe(2);
    for (const bad of ['https://www.instagram.com/p/x', 'https://www.quora.com/Why', 'https://www.answers.com/q', 'https://physics.stackexchange.com/q/1', 'https://www.reddit.com/r/physics', 'https://www.physicsforums.com/t']) {
      expect(sourceTier(bad)).toBeUndefined();
    }
    expect(sourceTier('not a url')).toBeUndefined();
  });
});

describe('pickSources', () => {
  it('drops excluded, untitled and duplicate results, best first, at most three', () => {
    const picked = pickSources([
      r('https://www.instagram.com/p/ramp'),
      r('https://someblog.example/ramp', 'Ramps for fun'),
      r('https://www.quora.com/ramp'),
      r('https://unrelated.example/files/123.pdf', ''),
      r('https://unrelated.example/doc', 'Untitled document'),
      r('https://unrelated.example/doc2', 'report-final.pdf'),
      r('https://unrelated.example/doc3', 'https://unrelated.example/doc3'),
      r('https://van.physics.illinois.edu/ask/183', 'Balls rolling down the ramp'),
      r('https://en.wikipedia.org/wiki/Inclined_plane', '| Inclined plane - Wikipedia |'),
      r('https://simple.wikipedia.org/wiki/Inclined_plane', 'Inclined plane - Wikipedia'),
      r('https://phys.libretexts.org/rolling', 'Rolling motion'),
      r('https://physics.info/rolling', 'Rolling'),
      { url: 'javascript:alert(1)', title: 'x' },
      null,
    ]);
    expect(picked.map((p) => p.url)).toEqual(['https://en.wikipedia.org/wiki/Inclined_plane', 'https://phys.libretexts.org/rolling', 'https://physics.info/rolling']);
    expect(picked[0]!.title).toBe('Inclined plane - Wikipedia');
    expect(picked).toHaveLength(MAX_SOURCES);
  });

  it('prefers university sites over other sites, and uses other sites only when nothing better came back', () => {
    expect(pickSources([r('https://someblog.example/a'), r('https://www.usna.edu/physics/ramp', 'Rolling on an incline')]).map((p) => p.url)).toEqual([
      'https://www.usna.edu/physics/ramp',
    ]);
    expect(pickSources([r('https://a.example/1'), r('https://b.example/2', 'Second page'), r('https://c.example/3', 'Third page')]).map((p) => p.url)).toEqual([
      'https://a.example/1',
      'https://b.example/2',
    ]);
    expect(pickSources([])).toEqual([]);
  });

  it('cleans and shortens content', () => {
    const [p] = pickSources([r('https://en.wikipedia.org/wiki/X', 'Some topic', `a\n\n  b ${'c'.repeat(700)}`)]);
    expect(p!.content.startsWith('a b ')).toBe(true);
    expect(p!.content.length).toBe(600);
  });
});
