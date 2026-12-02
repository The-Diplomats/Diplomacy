import type { DbClient } from '@diplomacy/db';

import { requirePassword, type ScenarioUser, upsertVerifiedUser } from './users.js';

export const E2E_USER: ScenarioUser = {
  id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000001',
  email: 'e2e@diplomacy.gg',
  username: 'e2e_user',
};

// A second player for specs that need someone else's game, such as joining by invite code.
export const E2E_HOST: ScenarioUser = {
  id: '3f6c2a1e-8d4b-4f0a-9c7e-0e2e00000004',
  email: 'e2e-host@diplomacy.gg',
  username: 'e2e_host',
};

/** Verified users for the E2E specs, on dev, stage and the PR stack. */
export async function seedE2eAuth(db: DbClient): Promise<void> {
  // Prod smoke tests use the canary; these users' password lives in dev and stage secrets.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed the e2e users in production');
  }
  const password = requirePassword('E2E_USER_PASSWORD');
  await upsertVerifiedUser(db, E2E_USER, password);
  await upsertVerifiedUser(db, E2E_HOST, password);
}
