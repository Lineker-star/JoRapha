import Image from 'next/image';

/** Photos chosen by the owner, as web copies in public/images/photos (usage rights to be confirmed by the owner, see docs/build-status.md 7.18). */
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
