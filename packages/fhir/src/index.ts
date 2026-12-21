/**
 * @jorapha/fhir — mapping from the internal model to FHIR R4 resources (ADR-006: release and profiles still open,
 * so the release and system URIs sit in config.ts only). Export direction only; no production exchange yet.
 */
export const PACKAGE_NAME = '@jorapha/fhir' as const;

export * from './bundle';
export * from './config';
export * from './mappers';
export type * from './types';
