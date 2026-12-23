import { expect, test } from '@playwright/test';

test.describe('Synko Pre-Launch E2E Smoke Suite', () => {
  test('renders auth screen, toggles theme, and validates short password', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByText('Sign in to workspace')).toBeVisible();

    // Switch to Create account mode
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Create developer account')).toBeVisible();

    await page.locator('#username').fill('e2e_short_pw');
    await page.locator('#password').fill('short');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByText(/Password must be at least/i)).toBeVisible();
  });

  test('end-to-end flow: sign up -> create project -> task -> reload persistence -> docs -> MCP token', async ({
    page,
  }) => {
    const suffix = Date.now().toString(36).slice(-6);
    const username = `e2e_${suffix}`;
    const password = `SynkoE2e!${suffix}99`;

    await page.goto('/');
    await expect(page.getByText('Sign in to workspace')).toBeVisible();

    // 1. Sign up fresh isolated test user
    await page.getByRole('button', { name: 'Create account' }).click();
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();

    // Lands on Projects workspace overview after bootstrap
    await expect(page.getByRole('button', { name: /New Project/i })).toBeVisible({
      timeout: 20_000,
    });

    // 2. Create a new project via modal
    await page.getByRole('button', { name: /New Project/i }).click();
    await page.getByPlaceholder(/Mobile App, Thesis System/i).fill(`E2E Launch ${suffix}`);
    await page.getByRole('button', { name: 'Create Project' }).click();

    // Open the created project from the workspace grid
    await page.getByText(`E2E Launch ${suffix}`).first().click();
    await expect(page.getByRole('button', { name: /New Task/i })).toBeVisible();

    // 3. Create a task
    await page.getByRole('button', { name: /New Task/i }).click();
    await page.getByPlaceholder(/Task title/i).fill('Verify E2E reload route');
    await page.getByRole('button', { name: /^Create Task$/i }).click();

    await expect(page.getByText('Verify E2E reload route')).toBeVisible();

    // 4. Verify URL hash persistence across full page reload
    await expect(page).toHaveURL(/#\/projects\/[^/]+\/tasks/);
    await page.reload();
    await expect(page.getByText('Verify E2E reload route')).toBeVisible({ timeout: 20_000 });

    // 5. Navigate to Documents and create a spec with heading auto-title
    await page.getByText('Documents', { exact: true }).first().click();
    await expect(page).toHaveURL(/#\/projects\/[^/]+\/documents/);

    await page.getByRole('button', { name: /New Document/i }).first().click();
    const editor = page.locator('textarea').first();
    await editor.fill('# Release Verification Spec\n\n- [ ] Smoke test passed\n');
    await page.getByRole('button', { name: /Save/i }).first().click();

    await expect(page.getByText('Release Verification Spec').first()).toBeVisible();

    // 6. Navigate to Project Settings -> MCP & AI Agents, mint & revoke a token
    await page.getByText('Settings', { exact: true }).first().click();
    await page.getByRole('button', { name: /MCP & AI Agents/i }).click();

    await page.getByRole('button', { name: /Create Token|Generate Token/i }).first().click();
    await page.getByPlaceholder(/Cursor|Token name/i).first().fill('E2E Smoke Agent');
    await page.getByRole('button', { name: /Generate|Create Token/i }).last().click();

    // Raw sy_live_ token shown once
    await expect(page.getByText(/sy_live_/).first()).toBeVisible();
  });
});
