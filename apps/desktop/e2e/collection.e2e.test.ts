// The collection screen in the real app: the card table with its search, the card editor, the
// generation profile that goes with the next draft request, and renaming and deleting the
// collection. The cards come from the stand-in for the Claude API of ./drafting.
import type { Page } from 'playwright-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { card, createCollection, enterApp, openCreate, panel, startWithReplay } from './drafting';
import { createUserDataDir, launchApp, type LaunchedApp } from './launch';

let userData: ReturnType<typeof createUserDataDir>;
let replay: ReturnType<typeof createUserDataDir>;
let launched: LaunchedApp | null = null;

beforeEach(() => {
  userData = createUserDataDir();
  replay = createUserDataDir();
});

afterEach(async () => {
  await launched?.app.close();
  launched = null;
  userData.dispose();
  replay.dispose();
});

const PASTED = [
  'A cache entry lives for five minutes and each read renews it.',
  'Tools are rendered first, then the system prompt, then the messages.',
  'Any change to the bytes before the breakpoint invalidates the cached prefix that follows it.',
].join('\n\n');

const FIRST = 'How long does a cache entry live?';
const SECOND = 'How long is the default lifetime?';
const THIRD = 'What renews a cache entry?';

const sections = (page: Page) => page.getByRole('navigation', { name: 'Sections' });
const collections = (page: Page) => page.getByRole('navigation', { name: 'Collections' });
const editor = (page: Page) => page.getByRole('complementary', { name: 'Edit card' });
const profile = (page: Page) => page.getByRole('complementary', { name: 'Generation profile' });
const rows = (page: Page) => page.locator('.card-table tbody tr');
const questions = (page: Page) => rows(page).locator('.row-button').allTextContents();

async function pasteText(page: Page): Promise<void> {
  const field = page.getByLabel('Text to draft cards from');
  if (!(await field.isVisible())) await page.getByRole('button', { name: 'Paste text' }).click();
  await field.fill(PASTED);
}

async function draft(page: Page): Promise<void> {
  await panel(page)
    .getByRole('button', { name: /^Draft / })
    .click();
  await page.getByRole('heading', { level: 1, name: /^\d+ drafts? · / }).waitFor();
}

async function openCollection(page: Page, name: string): Promise<void> {
  await collections(page).getByRole('button', { name }).click();
  await page.getByRole('heading', { level: 1, name }).waitFor();
}

describe('Collection screen', () => {
  it('lists the cards, finds them, and edits and deletes one (F15, F16)', async () => {
    launched = await startWithReplay(
      userData.path,
      replay.path,
      [[card(FIRST), card(SECOND)], [card(THIRD)]],
      { withKey: true },
    );
    let { page } = launched;
    await createCollection(page, 'Notes');
    await page.getByText('This collection has no cards yet.').waitFor();
    await openCreate(page);
    await pasteText(page);
    await draft(page);
    await page.getByRole('button', { name: 'Save 2 to collection' }).click();
    await page.getByRole('status').getByText('2 cards saved to Notes.').waitFor();

    await openCollection(page, 'Notes');
    await page.getByText('2 cards · 2 due today · 1 source').waitFor();
    expect(await questions(page)).toEqual([FIRST, SECOND]);
    expect(await rows(page).first().locator('td').allTextContents()).toEqual([
      FIRST,
      'Pasted text · § Flip cards',
      'Today',
      'New',
    ]);
    // Nothing is chosen yet: the profile of the collection is on the right.
    await profile(page).getByRole('heading', { name: 'Generation profile' }).waitFor();

    // The search looks in questions, options and tags, whatever the case.
    await page.getByLabel('Search questions, options, tags').fill('DEFAULT');
    await expect.poll(() => questions(page)).toEqual([SECOND]);
    await page.getByLabel('Search questions, options, tags').fill('nothing like this');
    await page.getByText('No card matches this search.').waitFor();
    await page.getByLabel('Search questions, options, tags').fill('');
    await page.getByLabel('State').selectOption('Review');
    await page.getByText('No card matches this search.').waitFor();
    await page.getByLabel('State').selectOption({ label: 'All states' });
    await expect.poll(() => questions(page)).toEqual([FIRST, SECOND]);

    // A row opens the editor in the place of the profile.
    await rows(page).first().getByRole('button', { name: FIRST }).click();
    await editor(page).getByText('Not reviewed yet').waitFor();
    expect(await editor(page).getByRole('textbox', { name: 'Question' }).inputValue()).toBe(FIRST);
    expect(await editor(page).getByLabel('Option 1 is correct').isChecked()).toBe(true);
    await editor(page).getByText('From pasted text: there is no page to open.').waitFor();
    expect(await editor(page).getByRole('button', { name: 'Save changes' }).isDisabled()).toBe(
      true,
    );

    // An edit that breaks a rule of a card is refused in words, and the card stays as it was.
    await editor(page).getByLabel('Option 2', { exact: true }).fill('');
    await editor(page).getByRole('button', { name: 'Save changes' }).click();
    await editor(page).getByRole('alert').getByText('This card cannot be saved as it is').waitFor();
    await editor(page)
      .getByRole('alert')
      .getByText(/options/)
      .first()
      .waitFor();

    await editor(page).getByLabel('Option 2', { exact: true }).fill('Sixty minutes, fixed');
    await editor(page)
      .getByRole('textbox', { name: 'Question' })
      .fill('How long does an entry stay cached?');
    await editor(page).getByRole('button', { name: '+ Add option (max 5)' }).click();
    await editor(page).getByLabel('Option 5', { exact: true }).fill('A week');
    expect(
      await editor(page).getByRole('button', { name: '+ Add option (max 5)' }).isDisabled(),
    ).toBe(true);
    await editor(page).getByLabel('Tags').fill('caching, pricing, caching');
    await editor(page).getByRole('button', { name: 'Save changes' }).click();
    await expect
      .poll(() => questions(page))
      .toEqual(['How long does an entry stay cached?', SECOND]);
    expect(await editor(page).getByRole('alert').count()).toBe(0);
    expect(await editor(page).getByLabel('Tags').inputValue()).toBe('caching, pricing');
    await page.getByLabel('Search questions, options, tags').fill('pricing');
    await expect.poll(() => questions(page)).toEqual(['How long does an entry stay cached?']);

    // An edit that was not stored survives a visit to another section.
    await editor(page)
      .getByRole('textbox', { name: 'Explanation' })
      .fill('Five minutes, and a read renews it.');
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    await openCollection(page, 'Notes');
    expect(await editor(page).getByRole('textbox', { name: 'Explanation' }).inputValue()).toBe(
      'Five minutes, and a read renews it.',
    );

    // It is the edit of this collection: opening and editing a card of another one leaves it.
    await createCollection(page, 'Other');
    await page.getByRole('main').getByRole('button', { name: 'Add cards' }).first().click();
    await page.getByRole('toolbar', { name: 'Capture browser' }).waitFor();
    await pasteText(page);
    await draft(page);
    await page.getByRole('button', { name: 'Save 1 to collection' }).click();
    await page.getByRole('status').getByText('1 card saved to Other.').waitFor();
    await openCollection(page, 'Other');
    await rows(page).first().getByRole('button', { name: THIRD }).click();
    await editor(page)
      .getByRole('textbox', { name: 'Question' })
      .fill('What starts the five minutes again?');
    await openCollection(page, 'Notes');
    expect(await editor(page).getByRole('textbox', { name: 'Explanation' }).inputValue()).toBe(
      'Five minutes, and a read renews it.',
    );
    await openCollection(page, 'Other');
    expect(await editor(page).getByRole('textbox', { name: 'Question' }).inputValue()).toBe(
      'What starts the five minutes again?',
    );
    await editor(page).getByRole('button', { name: 'Revert' }).click();
    expect(await editor(page).getByRole('textbox', { name: 'Question' }).inputValue()).toBe(THIRD);

    await openCollection(page, 'Notes');
    await editor(page).getByRole('button', { name: 'Save changes' }).click();
    await expect
      .poll(() => editor(page).getByRole('button', { name: 'Save changes' }).isDisabled())
      .toBe(true);

    // The edit is in the database: it is there after a restart.
    await launched.app.close();
    launched = await launchApp(userData.path);
    ({ page } = launched);
    await enterApp(page);
    await openCollection(page, 'Notes');
    expect(await questions(page)).toEqual(['How long does an entry stay cached?', SECOND]);
    await rows(page).first().locator('.row-button').click();
    expect(await editor(page).getByLabel('Option 5', { exact: true }).inputValue()).toBe('A week');
    expect(await editor(page).getByLabel('Option 2', { exact: true }).inputValue()).toBe(
      'Sixty minutes, fixed',
    );
    expect(await editor(page).getByRole('textbox', { name: 'Explanation' }).inputValue()).toBe(
      'Five minutes, and a read renews it.',
    );

    // Deleting asks first.
    await editor(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await editor(page).getByRole('button', { name: 'Cancel' }).click();
    expect(await questions(page)).toHaveLength(2);
    await editor(page).getByRole('button', { name: 'Delete', exact: true }).click();
    await editor(page).getByRole('button', { name: 'Delete card' }).click();
    await expect.poll(() => questions(page)).toEqual([SECOND]);
    await page.getByText('1 card · 1 due today · 1 source').waitFor();
    await profile(page).waitFor();
    // One card is left here, and one in the other collection.
    await sections(page).getByText('2 cards to review today').waitFor({ state: 'attached' });

    // "Review 1" reviews this collection.
    await page.getByRole('main').getByRole('button', { name: 'Review 1' }).click();
    await page.getByText('1 due today · 0 reviewed').waitFor();
    expect(await page.getByLabel('Collection to review').inputValue()).not.toBe('');
  });

  it('edits the profile that goes with the next drafts, and renames and deletes (F2, F3)', async () => {
    const started = await startWithReplay(userData.path, replay.path, [[card(FIRST)]], {
      withKey: true,
    });
    launched = started;
    const { page, log } = started;
    await createCollection(page, 'Biology');
    await createCollection(page, 'Zoology');

    // Every field of the profile, and the warning about reference questions.
    await profile(page).getByText('Sent with every draft request for this collection.').waitFor();
    await profile(page)
      .getByText('Public practice questions or your own only. Never real exam questions.')
      .waitFor();
    expect(await profile(page).getByRole('button', { name: 'Save profile' }).isDisabled()).toBe(
      true,
    );
    await profile(page)
      .getByLabel('Question style')
      .fill('Scenario questions about animals, one paragraph of context.');
    await profile(page).getByRole('button', { name: '+ Add' }).click();
    await profile(page)
      .getByRole('textbox', { name: 'Reference question 1' })
      .fill('A heron stands still in shallow water. What is it doing?');
    await profile(page).getByRole('button', { name: '+ Add' }).click();
    await profile(page).getByText('Reference questions · 2').waitFor();
    await profile(page).getByRole('button', { name: 'Remove reference question 2' }).click();
    await profile(page)
      .getByLabel('Exam domains · one per line')
      .fill('Birds\n\n  Mammals \nbirds');
    await profile(page).getByLabel('Question language').selectOption('pt-BR');
    await profile(page).getByRole('group', { name: 'Default options' }).getByLabel('5').check();
    await profile(page).getByRole('group', { name: 'Question length' }).getByLabel('Long').check();
    await profile(page)
      .getByRole('group', { name: 'Kind of question' })
      .getByLabel('Scenario')
      .check();
    await profile(page).getByRole('group', { name: 'Difficulty' }).getByLabel('Hard').check();
    await profile(page).getByRole('group', { name: 'Explanation' }).getByLabel('Detailed').check();
    await profile(page).getByText('You have changes that are not saved.').waitFor();

    // Unsaved changes survive a visit to another section, and typing in the profile of another
    // collection, which keeps its own.
    await page
      .getByRole('navigation', { name: 'Areas' })
      .getByRole('button', { name: 'Settings' })
      .click();
    await page.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
    await openCollection(page, 'Biology');
    await profile(page).getByLabel('Question style').fill('Short questions about plants.');
    await openCollection(page, 'Zoology');
    expect(await profile(page).getByLabel('Question style').inputValue()).toBe(
      'Scenario questions about animals, one paragraph of context.',
    );
    await profile(page).getByRole('button', { name: 'Save profile' }).click();
    await profile(page).getByRole('status').getByText('Profile saved.').waitFor();

    // "Add cards" opens Create with this collection chosen, and the draft request carries the
    // profile as it was just saved (F4).
    await page.getByRole('button', { name: 'Add cards' }).first().click();
    await page.getByRole('toolbar', { name: 'Capture browser' }).waitFor();
    const picker = panel(page).getByLabel('Collection');
    expect(await picker.locator('option:checked').textContent()).toBe('Zoology');
    await pasteText(page);
    // The default of the profile is offered; the stand-in's card has four options.
    expect(await panel(page).getByLabel('Options per card').inputValue()).toBe('5');
    await panel(page).getByLabel('Options per card').selectOption('4');
    await draft(page);
    const system = JSON.stringify(log().requests[0]?.system);
    expect(system).toContain('Scenario questions about animals, one paragraph of context.');
    expect(system).toContain('A heron stands still in shallow water. What is it doing?');
    // The domains go with the profile, tidied when it was saved.
    expect(system).toContain('- Birds\\n- Mammals\\n');
    expect(system).toContain('Question style: scenario (every question is a scenario question)');
    await sections(page).getByText('1 drafts waiting').waitFor({ state: 'attached' });

    // Stats lists the domains of the profile, with no card in any of them yet (MVP 3).
    await sections(page).getByRole('button', { name: 'Stats' }).click();
    await page
      .getByRole('combobox', { name: 'Collection', exact: true })
      .selectOption({ label: 'Zoology' });
    const domains = page.locator('.domain-table tbody tr');
    await domains.first().waitFor();
    expect(await domains.locator('th').allTextContents()).toEqual(['Birds', 'Mammals']);
    await page.getByText('No cards yet: Birds, Mammals.').waitFor();

    // Rename, from the menu of the collection.
    await openCollection(page, 'Zoology');
    expect(await profile(page).getByLabel('Question language').inputValue()).toBe('pt-BR');
    expect(
      await profile(page).getByRole('group', { name: 'Difficulty' }).getByLabel('Hard').isChecked(),
    ).toBe(true);
    expect(
      await profile(page)
        .getByRole('group', { name: 'Default options' })
        .getByLabel('5')
        .isChecked(),
    ).toBe(true);
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Rename' }).click();
    await page.getByLabel('Collection name').fill('   ');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByRole('alert').waitFor();
    await page.getByLabel('Collection name').fill('Animals');
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.getByRole('heading', { level: 1, name: 'Animals' }).waitFor();
    await collections(page).getByRole('button', { name: 'Animals' }).waitFor();
    expect(await collections(page).getByRole('button', { name: 'Zoology' }).count()).toBe(0);

    // Delete asks first, and takes the drafts that were waiting for the collection with it.
    await page.getByRole('button', { name: 'More actions' }).click();
    await page.getByRole('menuitem', { name: 'Delete collection' }).click();
    const confirm = page.getByRole('group', { name: 'Delete this collection' });
    await confirm.getByText('Delete “Animals” and its 0 cards?').waitFor();
    await confirm.getByRole('button', { name: 'Delete collection' }).click();
    await page.getByRole('heading', { level: 1, name: 'Review' }).waitFor();
    expect(await collections(page).getByRole('button', { name: 'Animals' }).count()).toBe(0);
    await collections(page).getByRole('button', { name: 'Biology' }).waitFor();
    expect(await sections(page).getByText('drafts waiting').count()).toBe(0);
  });
});
