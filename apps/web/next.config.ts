import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ['@jorapha/domain', '@jorapha/i18n', '@jorapha/ui'],
  poweredByHeader: false,
  // "next dev" prints Server Action arguments by default: positions and application details must never be logged.
  logging: { serverFunctions: false },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
};

export default withNextIntl(nextConfig);
