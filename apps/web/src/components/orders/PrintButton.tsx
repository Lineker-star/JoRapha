'use client';

import { buttonClass } from '@/components/ui/Button';

/** Opens the browser's print dialog (save as PDF or print on paper). */
export function PrintButton({ label }: { label: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass('primary')}>
      {label}
    </button>
  );
}
