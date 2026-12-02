import { expect, type Page } from '@playwright/test';

export const appUrl = process.env.E2E_BASE_URL ?? 'http://localhost:5173';
export const apiUrl = process.env.E2E_API_URL ?? `${appUrl}/api`;

/** The seeded `e2e-auth` user, or the canary account on prod. */
export function credentials(): { identifier: string; password: string } {
  return { identifier: process.env.E2E_IDENTIFIER ?? 'e2e@diplomacy.gg', password: password() };
}

/** The scenario's second player. Not seeded on prod, so only non-smoke specs use it. */
export function hostCredentials(): { identifier: string; password: string } {
  return { identifier: 'e2e-host@diplomacy.gg', password: password() };
}

export async function signIn(page: Page, user = credentials()): Promise<void> {
  await page.goto('/auth/login');
  await page.getByLabel('Email or username').fill(user.identifier);
  await page.getByLabel('Password', { exact: true }).fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Games' })).toBeVisible();
}

function password(): string {
  const value = process.env.E2E_PASSWORD;
  if (!value) {
    throw new Error('E2E_PASSWORD is required');
  }
  return value;
}
