import { OverlayClient } from '../overlay-client';

export default async function AlertsPage({
  params,
  searchParams,
}: PageProps<'/overlay/[token]/alerts'>) {
  const { token } = await params;
  const query = await searchParams;
  const groupId = typeof query.group === 'string' ? query.group : undefined;
  return <OverlayClient groupId={groupId} kind="alerts" token={token} />;
}
