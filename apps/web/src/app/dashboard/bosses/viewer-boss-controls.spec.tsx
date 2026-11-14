import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ViewerBossControls } from './viewer-boss-controls';

describe('viewer-boss controls presentation', () => {
  it('renders the pixel user silhouette with horns and no empty status spacing', () => {
    const html = renderToStaticMarkup(
      <ViewerBossControls
        apiOrigin="http://localhost:3001"
        initialSettings={{ enabled: false, maximumHp: '10000', version: '1' }}
      />,
    );
    expect(html).toContain('<svg viewBox="0 -4 24 28"');
    expect(html.match(/<polygon /g)).toHaveLength(2);
    expect(html).toContain('<path d="M8 5H5V4H4V2H3V-3H5');
    expect(html).not.toContain('role="status"');
  });

  it('keeps the API-unavailable message visible', () => {
    const html = renderToStaticMarkup(
      <ViewerBossControls
        apiOrigin="http://localhost:3001"
        initialSettings={null}
      />,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain('Настройки недоступны.');
  });
});
