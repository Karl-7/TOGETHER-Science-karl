import { describe, expect, it, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import CreatorPage, { Studio } from './CreatorPage';
import CommunityPage from './CommunityPage';
import { LabPreview } from './engine/LabCanvas';
import { EXAMPLE_LABS } from './spec';
import { useCreatorStore } from './store';

const render = (el: JSX.Element) => renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);

beforeEach(() => {
  useCreatorStore.setState({ role: 'explorer', mine: [], published: [], votes: {} });
});

describe('creator screens (smoke)', () => {
  it('shows the Creator plan to explorers, marked as a preview with no payment', () => {
    const html = render(<CreatorPage />);
    expect(html).toContain('Become a Creator');
    expect(html).toContain('No payment');
    expect(html).not.toContain('card number');
  });

  it('shows the prompt box to creators', () => {
    const html = render(<Studio />);
    expect(html).toContain('Describe the lab you want to build');
    expect(html).toContain('Or start from an example');
  });

  it('lists example labs, starter labs and the course pack in the gallery', () => {
    const html = render(<CommunityPage />);
    for (const l of EXAMPLE_LABS) expect(html).toContain(l.title);
    expect(html).toContain('/play/');
    expect(html).toContain('Starter course pack');
    expect(html).toContain('Most starred');
    expect(html).toContain('Search labs');
  });

  it('renders a lab preview canvas', () => {
    const html = render(<LabPreview spec={EXAMPLE_LABS[0]!} />);
    expect(html).toContain('<canvas');
  });
});
