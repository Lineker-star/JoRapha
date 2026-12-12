import { AssistantControl } from '@/components/assistant/AssistantControl';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** AI assistant control (Step 6.1). The database decides what this person may see and change. */
export default async function AssistantControlPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  return <AssistantControl />;
}
