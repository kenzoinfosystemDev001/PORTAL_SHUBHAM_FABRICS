import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

/**
 * `next dev` writes to .next-dev and `next build` / `next start` use .next, so running the dev
 * server can never overwrite a production build (which made `next start` fail with
 * "Could not find a production build in the '.next' directory").
 * NEXT_DIST_DIR still overrides both, e.g. for a verification build beside a dev server.
 *
 * @param {string} phase
 * @returns {import('next').NextConfig}
 */
export default function nextConfig(phase) {
  return {
    distDir: process.env.NEXT_DIST_DIR || (phase === PHASE_DEVELOPMENT_SERVER ? '.next-dev' : '.next'),
    devIndicators: false,
    // Build with one worker process. With ~200 pages and ~230 API routes, one worker per CPU
    // exceeded the open-file limit on AWS Amplify's build machines ("EMFILE: too many open files").
    // NEXT_BUILD_CPUS raises it where the limit allows.
    experimental: {
      cpus: Number(process.env.NEXT_BUILD_CPUS) || 1,
      workerThreads: false,
    },
    serverExternalPackages: ['@shubham/database', '@prisma/client', 'prisma', 'exceljs'],
    outputFileTracingIncludes: {
      '/api/**/*': [
        './src/generated/client/**/*',
        '../packages/database/src/generated/client/**/*',
        './node_modules/@shubham/database/**/*',
      ],
    },
  };
}
