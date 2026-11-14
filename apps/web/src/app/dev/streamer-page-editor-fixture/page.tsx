import { notFound } from 'next/navigation';
import { StreamerPageEditor } from '../../dashboard/streamer-page/streamer-page-editor';
import type { StreamerPageDocument } from '../../streamer-page-types';

const document: StreamerPageDocument = {
  schemaVersion: 1,
  branding: {
    title: 'Путь чата лежит через босса',
    description: 'Каждый удар двигает рейд. Добейте Пепельного Тирана вместе.',
    theme: 'inferno',
  },
  donations: {
    headline: 'Заряди критический удар',
    description: 'Выбери сумму — Boss Battle покажет точный урон до оплаты.',
    enabledCurrencies: ['RUB'],
    minimumAmountMinorByCurrency: { RUB: '10000' },
    presetAmountsMinorByCurrency: {
      RUB: ['10000', '30000', '50000', '100000'],
    },
    allowCustomAmount: true,
  },
  socialLinks: {},
  visibility: { public: true, showLeaderboard: true, showRecentHits: true },
  legal: {
    disclosure:
      'Донат поддерживает стримера и наносит урон виртуальному боссу.',
    consentLabel: 'Я принимаю условия оплаты и обработки сообщения.',
  },
};

export default function StreamerPageEditorFixture() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <StreamerPageEditor
      apiOrigin="http://localhost:3001"
      initialSettings={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        publicSlug: 'zxchubbabubba',
        draftRevision: 3,
        publishedRevision: 2,
        version: '4',
        draft: {
          streamerId: '10000000-0000-4000-8000-000000000099',
          revision: 3,
          state: 'draft',
          document,
          sourceRevision: 1,
          publishedAt: null,
          createdAt: '2026-09-25T00:00:00.000Z',
        },
      }}
      publicUrl="http://localhost:3000/zxchubbabubba"
      session={{
        streamerId: '10000000-0000-4000-8000-000000000099',
        displayName: 'ZXCHUBBABUBBA',
        twitchBroadcasterId: '123456789',
        twitchLogin: 'zxchubbabubba',
        twitchDisplayName: 'ZXCHUBBABUBBA',
        publicSlug: 'zxchubbabubba',
        accessRole: 'streamer',
        expiresAt: '2099-12-31T23:59:59.000Z',
      }}
    />
  );
}
