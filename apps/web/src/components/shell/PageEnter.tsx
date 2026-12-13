import type { ReactNode } from 'react';

/** Each screen slides in softly, like in an installed app (no movement when the person asked for less of it). */
export function PageEnter({ children }: { children: ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
