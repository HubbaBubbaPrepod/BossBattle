import { notFound } from 'next/navigation';
import { ContentReviewFixture } from './review-fixture';
export default function Page() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return <ContentReviewFixture />;
}
