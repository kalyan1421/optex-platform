import { expect, type Locator } from '@playwright/test';

/** Waits until React answers for [locator]; an earlier click or key is lost. */
export async function interactive(locator: Locator): Promise<Locator> {
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith('__reactProps'))))
    .toBe(true);
  return locator;
}
