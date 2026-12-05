import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Field, Input, StatusLine, Tabs, TabPanel } from '../design';
import { MemoryRouter } from 'react-router-dom';
import { NotFound } from './NotFound';

describe('design primitives', () => {
  it('Field wires label, hint and error to the control', () => {
    const html = renderToStaticMarkup(
      <Field label="Length" hint="Pivot to centre" error="Enter a number" id="len">
        <Input />
      </Field>,
    );
    expect(html).toContain('for="len"');
    expect(html).toContain('id="len"');
    expect(html).toContain('aria-describedby="len-error len-hint"');
    expect(html).toContain('aria-invalid="true"');
  });

  it('StatusLine states the mode in words, not colour alone', () => {
    expect(renderToStaticMarkup(<StatusLine mode="rehearsal" />)).toContain('Rehearsal');
    expect(renderToStaticMarkup(<StatusLine mode="none" />)).toContain('No instrument');
    expect(renderToStaticMarkup(<StatusLine mode="waiting" />)).not.toContain('Live');
  });

  it('Tabs link each tab to its panel', () => {
    const html = renderToStaticMarkup(
      <>
        <Tabs id="v" label="View" value="a" onChange={() => {}} tabs={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} />
        <TabPanel tabs="v" value="a" active>
          x
        </TabPanel>
      </>,
    );
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-controls="v-panel-a"');
    expect(html).toContain('aria-labelledby="v-tab-a"');
  });
});

describe('404 page', () => {
  it('names itself in the page heading', () => {
    const html = renderToStaticMarkup(<MemoryRouter><NotFound /></MemoryRouter>);
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
