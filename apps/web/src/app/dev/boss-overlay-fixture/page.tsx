import { notFound } from 'next/navigation';
import { BossOverlayFixture } from './fixture';

export default function BossOverlayFixturePage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <BossOverlayFixture />;
}
