import { MAX_DESIGN_FILES, MAX_DESIGN_MB } from '@workmesh/contracts';
import type { NextConfig } from 'next';

const api = process.env.WORKMESH_API_URL ?? 'http://127.0.0.1:4200';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: { proxyClientMaxBodySize: `${MAX_DESIGN_FILES * MAX_DESIGN_MB + 1}mb`, proxyTimeout: 10 * 60_000 },
  rewrites: async () => [{ source: '/api/v1/:path*', destination: `${api}/api/v1/:path*` }],
  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    },
  ],
};

export default nextConfig;
