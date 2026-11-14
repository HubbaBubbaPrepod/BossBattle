import { notFound } from 'next/navigation';
import { ViewerBossSelectionFixture } from './fixture';

export default function ViewerBossFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ViewerBossSelectionFixture />;
}
