import Image from 'next/image';

import { Icon, type IconName } from './Icon';

/** Photos chosen by the owner, as web copies in public/images/photos (usage rights and permission from the people shown confirmed by the owner on 2026-12-21, see docs/build-status.md 7.18). */
export const PHOTOS = {
  consultClinic: '/images/photos/consult-clinic.webp',
  remoteVisit: '/images/photos/remote-visit.webp',
  recordsReview: '/images/photos/records-review.webp',
  careTeam: '/images/photos/care-team.webp',
  clinicTalk: '/images/photos/clinic-talk.webp',
  clinicianPortrait: '/images/photos/clinician-portrait.webp',
} as const;

export type PhotoName = keyof typeof PHOTOS;

/**
 * A decorative photo filling its (relative, sized) parent. The text beside it says everything, so the photo has an
 * empty alt and screen readers skip it.
 */
export function Photo({
  name,
  sizes = '(min-width: 1024px) 33vw, 90vw',
  className = '',
  priority = false,
}: {
  name: PhotoName;
  sizes?: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <Image
      src={PHOTOS[name]}
      alt=""
      fill
      sizes={sizes}
      priority={priority}
      className={`object-cover ${className}`}
    />
  );
}

/**
 * A banner photo for computers: framed, slightly tilted, with the page's icon on a white chip and a gold ring behind.
 * Decorative only (no claim on the people in it); the caller hides it on phones and positions it.
 */
export function BannerPhoto({
  name,
  icon,
  className = '',
  priority = false,
}: {
  name: PhotoName;
  icon: IconName;
  className?: string;
  priority?: boolean;
}) {
  return (
    <div aria-hidden="true" className={`pointer-events-none h-48 w-72 ${className}`}>
      <span className="absolute -inset-4 rounded-[2.25rem] border-[3px] border-dashed border-gold-300/80" />
      <span className="absolute inset-0 rotate-[3deg] overflow-hidden rounded-[1.75rem] bg-brand-100 shadow-lift ring-4 ring-white">
        <Photo name={name} sizes="288px" priority={priority} />
      </span>
      <span className="absolute -bottom-3 -left-4 flex h-12 w-12 rotate-[-6deg] items-center justify-center rounded-2xl bg-white text-brand-600 shadow-card ring-1 ring-brand-100">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <span className="absolute -top-3 -right-3 flex h-9 w-9 items-center justify-center rounded-full bg-gold-400 text-brand-950 shadow-card">
        <Icon name="heart" className="h-4 w-4" />
      </span>
    </div>
  );
}
