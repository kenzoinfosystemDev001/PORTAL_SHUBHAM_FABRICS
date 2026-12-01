// PM2 process definition for the NestJS API on EC2 (no Docker).
// Used by infrastructure/ec2/deploy-native.sh:
//   pm2 startOrReload infrastructure/ec2/ecosystem.config.js --update-env
//
// Secrets are NOT set here: backend/src/load-env.ts reads backend/.env (git-ignored) at startup.
const path = require('path');

module.exports = {
  apps: [
    {
      name: 'shubham-api',
      cwd: path.resolve(__dirname, '..', '..'),
      script: 'backend/dist/main.js',
      // One process: the floor-board Socket.io gateway keeps state in memory.
      exec_mode: 'fork',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
      },
      max_memory_restart: '700M',
      exp_backoff_restart_delay: 2000,
      kill_timeout: 10000,
      time: true,
    },
  ],
};
