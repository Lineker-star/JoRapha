import { Icon } from '@/components/ui/Icon';
import { initials } from '@/lib/scheduling/search';

/** A clinician's initials. There are no photos: the platform does not collect any. */
export function Avatar({
  name,
  className = 'h-14 w-14 text-lg',
}: {
  name: string | null;
  className?: string;
}) {
  const letters = initials(name);
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-2xl bg-brand-200 font-extrabold tracking-tight text-brand-950 ${className}`}
    >
      {letters || <Icon name="stethoscope" className="h-1/2 w-1/2" />}
    </span>
  );
}
