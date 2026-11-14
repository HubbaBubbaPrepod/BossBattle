import { BossBarEditor } from '../boss-bar-editor';

export default async function BossBarEditorPage(
  props: PageProps<'/dashboard/boss-bars/[templateId]'>,
) {
  const { templateId } = await props.params;
  return <BossBarEditor templateId={templateId} />;
}
