import { notFound } from 'next/navigation';
import { defaultAlertWidgetDocument } from '../../alert-widget-types';
import { AlertsOverlay } from '../../overlay/[token]/overlay-client';

const layouts = [
  'image-top',
  'image-bottom',
  'image-left',
  'image-right',
  'image-background',
] as const;

export default async function AlertsOverlayFixturePage({
  searchParams,
}: PageProps<'/dev/alerts-overlay-fixture'>) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const document = defaultAlertWidgetDocument();
  const query = await searchParams;
  const layout = layouts.find((item) => item === query.layout) ?? document.card.layout;
  return (
    <div style={{ minHeight: '100vh', background: '#20232b' }}>
      <AlertsOverlay
        alert={{
          id: 'fixture-donation',
          source: 'donation',
          displayName: 'TEST_RAIDER',
          amountMinor: '15000',
          effectiveDamage: '100',
          occurredAt: '2026-09-28T00:00:00.000Z',
        }}
        document={{
          ...document,
          card: { ...document.card, layout },
          variants: {
            ...document.variants,
            donation: {
              ...document.variants.donation,
              imageUrl: 'http://localhost:3000/art/portal-arena-v1.png',
              message: 'СПАСИБО ЗА ПОДДЕРЖКУ',
            },
          },
        }}
        exiting={false}
      />
    </div>
  );
}
