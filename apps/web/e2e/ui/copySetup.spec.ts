/**
 * Copy setup (components/copy/*, copy/CopySetupSheet.tsx, copy/live.ts): the copy
 * window's two steps - the rules, then where it runs (the ValueDesk executor by
 * default, or this browser) - and what each place needs: on the executor its
 * sign-in (the copy setup keeps it as a step of its own; the bots setup merged it
 * into the terms signature, owner 2026-11-23), the copy terms (with ValueDesk's own
 * terms in front), the copy fee, the key.
 *
 * Against the dev web the "ValueDesk executor" is the local one (127.0.0.1:8799, via
 * Vite's /api/copy proxy), so a terms signature stays on this machine.
 * The throwaway wallet has no SoDEX account: the fee and key steps stop at "deposit
 * first" before the wallet is asked anything. With --live (a funded wallet) the
 * wallet is asked for the key and fee signatures and REJECTS them: nothing is
 * registered on SoDEX.
 */
import assert from 'node:assert/strict';
import type { Locator } from 'playwright-core';
import { connectWallet, uiSuite, until } from './harness';
import { copy } from './copy';

const h = uiSuite(import.meta.filename);


const has = async (l: Locator) => (await l.count()) > 0;

h.test('the copy window: the rules, then where it runs - the ValueDesk executor by default', async ({ page }) => {
  const c = copy(page);
  await c.open();
  assert.equal(await c.modal.getByRole('switch', { name: 'Paper copy' }).count(), 0, 'no paper option: copies are live');
  await c.next();
  assert.ok(await c.place('ValueDesk executor').isChecked(), 'copies run on the ValueDesk executor by default');
  // No wallet: the first thing it needs, and nothing starts.
  assert.ok((await c.titles()).includes('Connect wallet'));
  assert.ok(await c.modal.getByRole('button', { name: 'Start copying', exact: true }).isDisabled());
}, { path: '/copy' });

h.test('two run places, each with its own steps', async ({ page }) => {
  await connectWallet(page);
  const c = copy(page);
  await c.open();
  await c.next();

  const hosted = await c.titles();
  for (const t of ['Sign in to the ValueDesk executor', 'Accept the copy trading terms', 'Approve the copy fee', 'Approve the copy key']) {
    assert.ok(hosted.includes(t), `ValueDesk executor: ${t} (has ${hosted.join(' | ')})`);
  }
  assert.ok(await has(c.step('Approve the copy key').getByText(/held by the ValueDesk executor/)), 'the executor holds the key');

  await c.place('This browser').check();
  // The browser needs the same steps minus the executor's sign-in; its own is the key note.
  await until(page, async () => await has(c.modal.getByText(/At most \d+ days in a browser/)), 'the browser key note');
  const browser = await c.titles();
  assert.deepEqual(browser, hosted.filter((t) => t !== 'Sign in to the ValueDesk executor'), `this browser needs the same steps, minus the sign-in: ${browser.join(' | ')}`);
  assert.ok(await has(c.modal.getByText('The key stays in this browser.')));

  // No self-hosted pick anymore (owner 2026-11-07): a copier of your own keeps working when paired, but is not offered here.
  assert.equal(await c.modal.getByRole('radio', { name: /^Self-hosted / }).count(), 0, 'no self-hosted pick');

  await c.place('ValueDesk executor').check();
  await until(page, async () => (await c.titles()).includes('Accept the copy trading terms'), 'the executor steps again');
}, { path: '/copy' });

h.test('the executor sign-in: one day-key approval, then the terms open the key step', async ({ page, wallet }) => {
  await connectWallet(page);
  const c = copy(page);
  await c.open();
  await c.next();
  // The copy setup keeps the sign-in as a step of its own (the bots setup merged it into the terms, owner 2026-11-23).
  // The wallet approves this browser's day key once; the sign-in itself is signed by it (no second popup).
  const mark = wallet.mark();
  const signInBtn = c.step('Sign in to the ValueDesk executor').getByRole('button', { name: 'Sign in', exact: true });
  await signInBtn.click();
  await until(page, async () => (await signInBtn.count()) === 0, 'signed in: the sign-in step is done');
  assert.deepEqual(wallet.since(mark).filter((r) => r.outcome === 'signed').map((r) => r.kind), ['day-key'], 'one signature: the day key the sign-in is signed with');
  await c.acceptTerms(wallet);
  // Signed in with the terms accepted: the key's Approve opens.
  const keyApprove = c.step('Approve the copy key').getByRole('button', { name: 'Approve', exact: true });
  await until(page, async () => await keyApprove.isEnabled(), 'the key Approve, open once signed in');
}, { path: '/copy' });

h.test('the copy terms: the statements ticked, then the gate and the modal sign, and the step counts as done', async ({ page, wallet }) => {
  await connectWallet(page);
  const c = copy(page);
  await c.open();
  await c.next();
  const before = await c.progress.textContent();
  await c.acceptTerms(wallet);
  await until(page, async () => (await c.progress.textContent()) !== before, 'the step to count as done');
  assert.ok(!(await c.step('Accept the copy trading terms').getByRole('button', { name: 'Review' }).isVisible()), 'no Review left');
}, { path: '/copy' });

h.test('fee and key: a wallet without a SoDEX account is told to deposit first, and the wallet is asked nothing', async ({ page, wallet }) => {
  await connectWallet(page);
  const c = copy(page);
  await c.open();
  await c.next();
  // The executor's sign-in first, then the terms.
  const signInBtn = c.step('Sign in to the ValueDesk executor').getByRole('button', { name: 'Sign in', exact: true });
  await signInBtn.click();
  await until(page, async () => (await signInBtn.count()) === 0, 'signed in: the sign-in step is done');
  await c.acceptTerms(wallet);

  const mark = wallet.mark();
  // The fee: a build without a builder charges none (nothing to approve); else its Approve stops at the deposit.
  const fee = c.step('Approve the copy fee');
  const feeApprove = fee.getByRole('button', { name: 'Approve', exact: true });
  if (await feeApprove.isVisible()) {
    await feeApprove.click();
    await c.modal.getByText(/no SoDEX account yet\. Deposit first/).first().waitFor({ state: 'visible' });
  }
  // The key: Approve is open once signed in with the terms accepted, and stops at the deposit.
  const keyApprove = c.step('Approve the copy key').getByRole('button', { name: 'Approve', exact: true });
  await until(page, async () => await keyApprove.isEnabled(), 'the key Approve');
  await keyApprove.click();
  await c.modal.getByText(/no SoDEX account yet\. Deposit first/).first().waitFor({ state: 'visible' });
  assert.deepEqual(wallet.since(mark), [], 'nothing was asked of the wallet');
}, { path: '/copy', throwaway: 'a funded wallet has a SoDEX account' });

h.test('fee and key with a funded wallet: the wallet is asked for exactly the approval and the key, and rejects both', async ({ page, wallet, skip }) => {
  await connectWallet(page);
  const c = copy(page);
  await c.open();
  await c.next();
  await c.place('This browser').check();
  if (await c.step('Accept the copy trading terms').getByRole('button', { name: 'Review' }).isVisible()) await c.acceptTerms(wallet);
  wallet.reject = new Set(['builder', 'trading-key']);
  const feeApprove = c.step('Approve the copy fee').getByRole('button', { name: 'Approve', exact: true });
  if (await feeApprove.isVisible()) {
    const m = wallet.mark();
    await feeApprove.click();
    await until(page, () => wallet.since(m).some((r) => r.kind === 'builder'), 'the builder approval to be asked', 30_000);
    assert.deepEqual(wallet.since(m).map((r) => [r.primaryType, r.outcome]), [['ApproveBuilderFeeAction', 'rejected']]);
  }
  const keyApprove = c.step('Approve the copy key').getByRole('button', { name: 'Approve', exact: true });
  if (!(await keyApprove.isVisible())) return skip('this wallet already has a copy key in this browser');
  const m = wallet.mark();
  await keyApprove.click();
  await until(page, () => wallet.since(m).some((r) => r.kind === 'trading-key'), 'the key registration to be asked', 30_000);
  assert.deepEqual(wallet.since(m).map((r) => [r.primaryType, r.outcome]), [['UserSignedAddAPIKeyAction', 'rejected']]);
  await until(page, async () => await keyApprove.isEnabled(), 'Approve, ready again');
}, { path: '/copy', live: 'the fee and key signatures need a SoDEX account (VS_E2E_KEY); both are rejected in the wallet', timeout: 180_000 });
