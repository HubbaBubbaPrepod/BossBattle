import { OverlayClient } from '../overlay-client';

export default async function BossBarPage(
  props: PageProps<'/overlay/[token]/boss-bar'>,
) {
  const { token } = await props.params;
  return <OverlayClient token={token} kind="boss-bar" />;
}
