import { AssistantControl } from '@/components/assistant/AssistantControl';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

/** AI assistant review (Step 6.1): a clinical reviewer approves the policy and can stop the assistant. */
export default async function AssistantReviewPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  return <AssistantControl />;
}
