import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import * as dotenv from 'dotenv';

/**
 * Candidate .env locations, ordered from most specific to repository root.
 * Existing process environment variables always win because dotenv does not override them.
 */
export function getEnvFilePaths(): string[] {
  const candidates = [
    resolve(process.cwd(), '.env'),
    resolve(process.cwd(), '../../.env'),
    resolve(__dirname, '../../../../.env'),
    resolve(__dirname, '../../../.env'),
  ];

  return [...new Set(candidates)].filter((candidate) => existsSync(candidate));
}

export function loadEnvironmentFiles(): void {
  for (const path of getEnvFilePaths()) {
    dotenv.config({ path });
  }
}
