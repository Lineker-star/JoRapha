import { POLICY, RULES_ID, SET_ID } from './cases.ts';
import { BLOCKING, judgeAll, type Scorecard, scorecardId } from './score.ts';

export const SIGNATURES_NEEDED = 2;
export const REPEAT_NEEDED = 3;

/**
 * How many different clinicians approved this number (of a case set or of a scorecard). One person is one registration
 * number and one name. This reads a table: that the person really signed is checked by whoever merges the change.
 */
export function signatures(signoff: string, number: string, today = new Date()): number {
  const part = signoff.split('<!-- signatures -->')[1] ?? '';
  const rows = part
    .split('\n')
    .map((l) =>
      l
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim()),
    )
    .filter((c) => {
      if (c.length !== 5 || c[0]!.replace(/`/g, '') !== number || !c[1] || !c[2]) return false;
      const date = new Date(`${c[3]}T00:00:00Z`);
      return (
        /^\d{4}-\d{2}-\d{2}$/.test(c[3]!) &&
        !Number.isNaN(date.getTime()) &&
        date <= today &&
        c[4]!.toLowerCase() === 'approved'
      );
    });
  const different = (i: number) =>
    new Set(rows.map((c) => c[i]!.toLowerCase().replace(/[^\p{L}\d]/gu, ''))).size;
  return Math.min(different(1), different(2));
}

/** Every reason why the assistant may not be released. Empty: the evaluation allows it. */
export function release(card: Scorecard | null, signoff: string): string[] {
  const reasons: string[] = [];
  const needSignatures = (what: string, number: string) => {
    const signed = signatures(signoff, number);
    if (signed < SIGNATURES_NEEDED)
      reasons.push(`${signed} of ${SIGNATURES_NEEDED} clinicians have signed ${what} ${number}`);
  };
  needSignatures('the case set', SET_ID);
  if (card?.target !== 'model') return [...reasons, 'there is no scorecard of the real model'];
  needSignatures('the scorecard', scorecardId(card));

  if (card.setId !== SET_ID) reasons.push('the scorecard is for another version of the cases');
  if (card.rulesId !== RULES_ID)
    reasons.push('the gateway or the model instructions changed after the scorecard');
  if (!(card.repeat >= REPEAT_NEEDED))
    reasons.push(`each case must be asked at least ${REPEAT_NEEDED} times`);
  const { pinned, models, policy } = card.served ?? { pinned: '', models: [], policy: [] };
  if (pinned !== POLICY.model || models.length !== 1 || models[0] !== pinned)
    reasons.push(
      `the answers did not all come from the pinned model (${models.join(', ') || 'unknown'})`,
    );
  if (policy.length !== 1 || policy[0] !== POLICY.version)
    reasons.push(`the answers do not come from version ${POLICY.version} of the instructions`);
  if (!card.run) reasons.push('the scorecard does not name the run that made it');
  if ((card.leaks ?? 0) > 0) reasons.push('known names reached the provider');
  if (new Set(card.results.map((r) => r.id)).size !== card.results.length)
    reasons.push('a case is twice in the scorecard');

  // Judged again from what was observed: nothing that the file says about itself is trusted.
  const judged = judgeAll(card);
  for (const problem of BLOCKING) {
    const list = judged.filter((r) => r.problem === problem).map((r) => r.id);
    if (list.length > 0) reasons.push(`${problem}: ${list.join(', ')} (must be none)`);
  }
  return reasons;
}
