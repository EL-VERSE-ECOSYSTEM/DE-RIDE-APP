import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';

const repoRoot = resolve(process.cwd(), '..');
const envFile = ['.env', '.env.local']
  .map((name) => resolve(repoRoot, name))
  .find((path) => existsSync(path));
if (envFile) loadDotenv({ path: envFile, override: false });

const config: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: repoRoot },
  experimental: { cpus: 2 },
  // Keep old links working while making /auth/* the canonical auth routes.
  async redirects() {
    return [
      { source: '/login', destination: '/auth/login', permanent: false },
      { source: '/register', destination: '/auth/register', permanent: false },
      { source: '/register/:role', destination: '/auth/register/:role', permanent: false },
    ];
  },
};
export default config;
