import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AccountSettings } from './account-settings';

describe('account integrations', () => {
  it('does not offer DonationAlerts donation ingestion to a streamer', () => {
    const html = renderToStaticMarkup(
      <AccountSettings
        account={{
          displayName: 'Streamer',
          publicSlug: 'streamer',
          providers: [],
        }}
        apiOrigin="http://localhost:3001"
        returnTo="/dashboard/account"
      />,
    );
    expect(html).toContain('TWITCH');
    expect(html).toContain('GOOGLE');
    expect(html).toContain('VK ID');
    expect(html).not.toContain('DonationAlerts');
    expect(html).not.toContain('/integrations/donation-alerts');
  });
});
