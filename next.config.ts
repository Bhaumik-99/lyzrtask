import path from 'node:path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['unpdf', 'pdf-lib', 'xlsx'],
  outputFileTracingRoot: path.join(__dirname),
  outputFileTracingIncludes: {
    '/api/**': ['./sample-data/**/*'],
  },
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals.push('node:sqlite');
      }
    }
    return config;
  },
};

export default nextConfig;
