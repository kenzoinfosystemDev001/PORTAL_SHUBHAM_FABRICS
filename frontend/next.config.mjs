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
        // The Excel exports (production sheet and challan) load ExcelJS and its packages at run time. On AWS
        // Amplify they must be listed here as well, or the route fails to load and returns a bare HTTP 500.
        './node_modules/exceljs/**/*',
        './node_modules/archiver/**/*',
        './node_modules/dayjs/**/*',
        './node_modules/fast-csv/**/*',
        './node_modules/jszip/**/*',
        './node_modules/readable-stream/**/*',
        './node_modules/saxes/**/*',
        './node_modules/tmp/**/*',
        './node_modules/unzipper/**/*',
        './node_modules/uuid/**/*',
      ],
    },
    // The Prisma client is traced from three places. Ship them, but not files a Linux server never
    // loads: the Windows/macOS query engines (committed with the generated client) and TypeScript
    // declarations. Without this the bundle exceeded AWS Amplify's 220 MB output limit.
    outputFileTracingExcludes: {
      '**': [
        './src/generated/**/query_engine-windows.dll.node',
        './src/generated/**/libquery_engine-darwin*',
        './src/generated/**/*.d.ts',
        '../packages/database/**/query_engine-windows.dll.node',
        '../packages/database/**/libquery_engine-darwin*',
        '../packages/database/**/*.d.ts',
      ],
    },
  };
}
