import { expect, test, type Locator } from '@playwright/test';
import { DASHBOARD_PASSWORD, URLS } from '../env';

/**
 * The 5-minute live demo (docs/demo-script.md), end to end in two browsers:
 * a buyer on the website and the sales team on the dashboard.
 */
test('a website buyer is qualified and books a viewing; the sales team takes over and closes the loop', async ({
  browser,
}) => {
  const buyerName = `E2E Buyer ${Date.now().toString(36)}`;
  const agentReply = 'أهلاً، أنا من فريق المبيعات. هل يناسبك الاتصال اليوم؟';
  const buyerFollowUp = 'Is parking included?';

  // ---------- Buyer: website chat ----------
  const buyer = await (await browser.newContext()).newPage();
  await buyer.goto(`${URLS.web}/en`);
  await buyer.getByRole('button', { name: 'Chat with us' }).click();
  const chat = buyer.getByRole('dialog', { name: 'Azure Crest assistant' });
  await chat.getByPlaceholder('Your name (optional)').fill(buyerName);
  await chat.getByRole('checkbox').check();
  await chat.getByRole('button', { name: 'Start chat' }).click();

  // Answer each qualifying question with its first quick reply until the bot offers a viewing.
  const bookViewing = chat.getByRole('button', { name: 'Book a viewing' });
  const quickReplies = quickReplyButtons(chat);
  for (let step = 0; step < 8 && !(await bookViewing.isVisible()); step++) {
    const option = quickReplies.first();
    await expect(option).toBeVisible();
    const label = await option.innerText();
    await option.click();
    await expect
      .poll(
        async () => (await bookViewing.isVisible()) || (await firstLabel(quickReplies)) !== label,
      )
      .toBe(true);
  }
  await bookViewing.click();
  await chat.locator('button[aria-pressed]').first().click(); // earliest slot
  await chat.getByRole('button', { name: 'Book viewing', exact: true }).click();
  await expect(chat).toContainText('Viewing booked for');

  // ---------- Sales team: dashboard ----------
  const team = await (await browser.newContext()).newPage();
  await team.goto(URLS.dashboard);
  await expect(team).toHaveURL(/\/login/); // locked until signed in
  await team.getByLabel('Team password').fill('wrong-password');
  await team.getByRole('button', { name: 'Sign in' }).click();
  await expect(team.getByRole('alert').filter({ hasText: 'Wrong password.' })).toBeVisible();
  await team.getByLabel('Team password').fill(DASHBOARD_PASSWORD);
  await team.getByRole('button', { name: 'Sign in' }).click();

  // The new lead is on the overview, already qualified.
  const leadLink = team.getByRole('link', { name: buyerName });
  await expect(leadLink).toBeVisible();
  await leadLink.click();
  await expect(team.getByText('The bot is answering this buyer.')).toBeVisible();
  await expect(team.getByText(buyerName).first()).toBeVisible();

  // Take over and reply in Arabic: the bot goes quiet.
  await team.getByPlaceholder('Write to the buyer…').fill(agentReply);
  await team.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(
    team.getByText('A salesperson is handling this conversation; the bot stays quiet.'),
  ).toBeVisible();
  await expect(team.getByText(agentReply)).toBeVisible();

  // The buyer sees the advisor's reply in the widget (the widget re-syncs while open).
  await expect(chat).toContainText(agentReply, { timeout: 45_000 });
  await expect(chat).toContainText('A human advisor will reply here shortly');

  // Live: the buyer writes again and it appears on the open dashboard without a reload.
  await chat.getByPlaceholder('Type a message…').fill(buyerFollowUp);
  await chat.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(team.getByText(buyerFollowUp)).toBeVisible({ timeout: 30_000 });

  // Site visit happened: mark it done → the lead moves to "Viewed".
  await team.getByRole('button', { name: 'Done', exact: true }).first().click();
  await expect(team.getByText('Done', { exact: true }).last()).toBeVisible();
  await expect(team.getByRole('combobox', { name: 'Change stage' })).toHaveValue('viewed');

  // Arabic UI, right to left.
  await team.getByRole('button', { name: 'العربية' }).click();
  await expect(team.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(team.getByText(agentReply)).toBeVisible();
});

/** The chat's quick-reply chips: every button except the widget's own controls. */
function quickReplyButtons(chat: Locator): Locator {
  return chat
    .getByRole('button')
    .filter({ hasNotText: /^(Talk to a human|Send|Book a viewing|×)$/ });
}

async function firstLabel(buttons: Locator): Promise<string> {
  return (
    await buttons
      .first()
      .innerText({ timeout: 1000 })
      .catch(() => '')
  ).trim();
}
