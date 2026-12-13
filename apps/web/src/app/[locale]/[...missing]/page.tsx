import { notFound } from 'next/navigation';

/** Any address that no page answers: the translated "not found" page instead of the framework's English one. */
export default function MissingPage() {
  notFound();
}
