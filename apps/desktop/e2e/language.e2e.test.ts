// The interface language (ADR 023): the system's at first, then the one chosen in Settings,
// kept on this computer and switched without reopening the app.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
});

describe('the interface language', () => {
  it('follows a Portuguese system, switches to English in Settings and keeps it', async () => {
    launched = await launchApp(userData.path, ['--lang=pt-BR']);
    let page = launched.page;
    await page.getByRole('heading', { name: 'Conecte sua chave de API (Anthropic)' }).waitFor();
    expect(await page.evaluate(() => document.documentElement.lang)).toBe('pt-BR');
    await page.getByRole('button', { name: 'Configurar depois' }).click();

    // The Board, the first screen, in Portuguese.
    await page.getByText('O seu dia de estudo em um só lugar.').waitFor();
    await page
      .getByRole('navigation', { name: 'Áreas' })
      .getByRole('button', { name: 'Ajustes' })
      .click();
    await page.getByRole('heading', { name: 'Configurações', level: 1 }).waitFor();
    await page.getByRole('combobox', { name: 'Idioma' }).selectOption('en');

    // The same screen, now in English, without reopening the app.
    await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Review' })
      .waitFor();
    expect(await page.getByRole('combobox', { name: 'Language' }).inputValue()).toBe('en');

    await launched.app.close();
    launched = await launchApp(userData.path, ['--lang=pt-BR']);
    page = launched.page;
    await page.getByText('Your study day in one place.').waitFor();
  });
});
