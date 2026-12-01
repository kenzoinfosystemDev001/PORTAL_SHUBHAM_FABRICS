import { resolve } from 'path';
import { config } from 'dotenv';

// Must be the first import in main.ts: @shubham/database reads DATABASE_URL as soon as it is imported.
// Loads worker/.env, then falls back to backend/.env (same database) for anything still unset.
// This file sits one level below worker/ in both src/ and dist/.
// Variables already set in the environment (e.g. by Docker on EC2) take precedence over both files.
config({ path: resolve(__dirname, '../.env') });
config({ path: resolve(__dirname, '../../backend/.env') });
