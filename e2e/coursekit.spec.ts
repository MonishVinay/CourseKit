import { expect, test } from '@playwright/test';

test.describe('Coursekit End-to-End Flow', () => {
  test('onboarding, builder, drafts, registration, social privacy, and settings', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByText('Sign in to Coursekit')).toBeVisible();

    // Ensure GA4 script never loads on non-production origins and optional consent toggle works
    await expect(page.locator('script[data-coursekit-ga]')).toHaveCount(0);
    const consentBtn = page.getByTestId('analytics-consent-toggle');
    await expect(consentBtn).toContainText('Analytics: Enabled (Opt out)');
    await consentBtn.click();
    await expect(consentBtn).toContainText('Analytics: Disabled (Enable)');
    await consentBtn.click();
    await expect(consentBtn).toContainText('Analytics: Enabled (Opt out)');

    // Sensitive authError route must also never inject analytics
    await page.goto('/login?authError=test_error');
    await expect(page.locator('script[data-coursekit-ga]')).toHaveCount(0);
    await page.goto('/');

    // 1. Sign in as onboarding-pending dev account 4-9412
    await page.getByRole('button', { name: /4-9412/i }).click();
    await expect(page).toHaveURL(/\/onboarding/);

    // Complete onboarding (Dual degree B3 + A7, Sem 3-2)
    await page.getByRole('button', { name: /Dual Degree/i }).first().click();
    await page.locator('#primary-branch').selectOption('B3');
    await page.locator('#secondary-branch').selectOption('A7');
    await page.locator('#current-sem').selectOption('3-2');
    await page.getByRole('button', { name: /Save & Enter Coursekit/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('Welcome back')).toBeVisible();
    await expect(page.getByText(/Community Reference \(Unverified\)/i)).toHaveCount(0);
    await expect(page.getByText(/has not been verified/i)).toHaveCount(0);

    // Verify new user defaults to Followers visibility and Main timetable only in Settings
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByRole('button', { name: /Followers.*Anyone who follows you/i })).toHaveClass(
      /border-\[#3B5BDB\]/,
    );
    await expect(page.getByLabel(/Also share my timetable drafts/i)).not.toBeChecked();

    // Sign out and sign in as primary seeded user 5-9047
    await page.getByRole('button', { name: /Sign out/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.getByRole('button', { name: /5-9047/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Community Reference \(Unverified\)/i)).toHaveCount(0);

    // 2. Catalogue & CDC Explorer (no-exam vs incomplete exam badges + 2-2 CDCs without unverified banners)
    await page.getByRole('link', { name: 'Catalogue & CDCs' }).click();
    await expect(page).toHaveURL(/\/catalogue/);
    const catSearch = page.getByPlaceholder(/Search by course code/i);
    await catSearch.fill('CS F266');
    await expect(page.getByText('No exam', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Incomplete exam info')).toHaveCount(0);
    await catSearch.fill('BITS U104');
    await expect(page.getByText('Incomplete exam info', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: /Mandatory Courses/i }).click();
    await expect(page.getByText(/Unverified Community Reference/i)).toHaveCount(0);
    await expect(page.getByText(/Unverified community reference/i)).toHaveCount(0);
    await expect(page.getByText('CS F211', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Branch Alone/i }).click();
    await expect(page.getByText('ECON F211', { exact: true })).toBeVisible();
    await expect(page.getByText('MGTS F211', { exact: true })).toBeVisible();

    // 3. Timetable Builder & Drafts
    await page.getByRole('link', { name: 'Timetable Builder' }).click();
    await expect(page).toHaveURL(/\/builder/);
    await expect(page.locator('#draft-switcher')).toBeVisible();
    await expect(page.locator('#draft-switcher')).toContainText('2-2 CS Primary Plan');

    // Verify separated Mid-Semester and Comprehensive Exam Schedule Summary sections with Course Name, Date, Time
    const examSummary = page.getByTestId('exam-schedule-summary');
    await expect(examSummary).toBeVisible();
    await expect(examSummary.getByRole('heading', { name: 'Mid-Semester Exams' })).toBeVisible();
    await expect(examSummary.getByRole('heading', { name: 'Comprehensive Exams' })).toBeVisible();
    await expect(examSummary.locator('th', { hasText: 'Course Name' }).first()).toBeVisible();
    await expect(examSummary.locator('th', { hasText: 'Date' }).first()).toBeVisible();
    await expect(examSummary.locator('th', { hasText: 'Time' }).first()).toBeVisible();
    await expect(examSummary.locator('td', { hasText: 'DATA STRUCTURES & ALGO' }).first()).toBeVisible();

    // Verify pre-selection clash indicator before adding a clashing section (CS F213 L1 clashes with CS F211 L1)
    await page.getByPlaceholder(/Code or title/i).fill('CS F213');
    await page.getByRole('button', { name: /CS F213/i }).first().click();
    await expect(page.getByText(/Class clash: CS F211 L1/i).first()).toBeVisible();

    // Verify single-section-per-component replacement & immediate clash recalculation on CS F241:
    // L1 -> L2 replaces cleanly without false self-clash while keeping T1 & P3 independent;
    // P3 -> P5 replaces P3 and triggers CS F212 P2 clash alert; P5 -> P4 clears it immediately.
    await page.getByPlaceholder(/Code or title/i).fill('CS F241');
    await page.getByRole('button', { name: /CS F241/i }).first().click();
    const sidebar = page.locator('aside');
    const cs241L2 = sidebar.getByRole('checkbox', { name: /^L2\b/i });
    const cs241L1 = sidebar.getByRole('checkbox', { name: /^L1\b/i });
    await expect(cs241L2.locator('..')).toContainText('No clash');
    await cs241L2.click();
    await expect(cs241L2).toBeChecked();
    await expect(cs241L1).not.toBeChecked();

    const cs241P5 = sidebar.getByRole('checkbox', { name: /^P5\b/i });
    const cs241P3 = sidebar.getByRole('checkbox', { name: /^P3\b/i });
    const cs241P4 = sidebar.getByRole('checkbox', { name: /^P4\b/i });
    await expect(cs241P5.locator('..')).toContainText(/Class clash: CS F212 P2/i);
    await cs241P5.click();
    await expect(cs241P5).toBeChecked();
    await expect(cs241P3).not.toBeChecked();
    await expect(page.getByRole('alert').getByText(/Class Timing Clash/i)).toBeVisible();

    await expect(cs241P4.locator('..')).toContainText('No clash');
    await cs241P4.click();
    await expect(cs241P4).toBeChecked();
    await expect(cs241P5).not.toBeChecked();
    await expect(page.getByText(/No class or exam clashes detected/i)).toBeVisible();
    await expect(sidebar.getByRole('checkbox', { name: /^T1\b/i })).toBeChecked();

    // Verify draft isolation: Alternative Sections Backup still retains its original sections (CS F241 P1)
    const draftSwitcher = page.locator('#draft-switcher');
    const altVal = await draftSwitcher
      .locator('option', { hasText: 'Alternative Sections Backup' })
      .getAttribute('value');
    const mainVal = await draftSwitcher
      .locator('option', { hasText: '2-2 CS Primary Plan' })
      .getAttribute('value');
    await draftSwitcher.selectOption(altVal!);
    await page.getByRole('button', { name: /Selected \(/i }).click();
    const altCs241Card = sidebar.locator('.rounded-xl', { hasText: 'CS F241' }).first();
    await expect(altCs241Card).toBeVisible();
    await expect(altCs241Card.getByRole('button', { name: /^P1\b/i })).toHaveClass(/bg-\[#3B5BDB\]/);
    await expect(altCs241Card.getByRole('button', { name: /^P4\b/i })).not.toHaveClass(/bg-\[#3B5BDB\]/);
    await draftSwitcher.selectOption(mainVal!);
    await page.getByRole('button', { name: /Search Courses/i }).click();

    // Verify selected non-CDC course (ECON F211) sorts to top alongside CDCs when search is empty, while extras (MGTS F211) do not
    await page.getByPlaceholder(/Code or title/i).fill('ECON F211');
    await page.getByRole('button', { name: /ECON F211/i }).first().click();
    const econL1 = sidebar.getByRole('checkbox', { name: /^L1\b/i });
    await econL1.click();
    await expect(econL1).toBeChecked();
    await page.getByPlaceholder(/Code or title/i).fill('');
    const sidebarCourseCodes = await sidebar
      .locator('.font-mono-code.font-bold.text-xs')
      .allInnerTexts();
    const econIdx = sidebarCourseCodes.indexOf('ECON F211');
    const anIdx = sidebarCourseCodes.indexOf('AN F312');
    const mgtsIdx = sidebarCourseCodes.indexOf('MGTS F211');
    expect(econIdx).toBeGreaterThanOrEqual(0);
    expect(anIdx).toBeGreaterThan(econIdx);
    expect(mgtsIdx).toBe(-1); // Not in top 60 because extras are not promoted
    await econL1.click();
    await expect(page.getByRole('button', { name: /Selected \(4\)/i })).toBeVisible();
    await expect(sidebar.getByText('ECON F211', { exact: true })).toHaveCount(0);

    await page.getByPlaceholder(/Code or title/i).fill('CS F241');
    await page.getByRole('button', { name: /CS F241/i }).first().click();

    // Verify Horizontal / Vertical layout toggle
    await page.getByRole('button', { name: 'Horizontal' }).click();
    await expect(page.locator('table th', { hasText: 'Day' })).toBeVisible();
    await page.getByRole('button', { name: 'Vertical' }).click();

    // Verify friend presence badge and 5-letter hover hint (Aarav) appear on sections
    const friendBadge = page.locator('aside [data-testid="friend-presence-badge"]').first();
    await expect(friendBadge).toBeVisible();
    await friendBadge.hover();
    await expect(friendBadge.getByText(/Aarav/)).toBeVisible();

    // Duplicate current draft and verify delete confirmation dialog (Cancel keeps, Delete removes)
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.locator('#draft-switcher')).toContainText('(Copy)');
    const copiedName = await page.locator('#draft-switcher option:checked').innerText();
    const cleanCopiedName = copiedName.replace(/\s*\(Main\)\s*$/, '').trim();

    await page.getByRole('button', { name: 'Delete' }).click();
    const deleteDialog = page.getByRole('dialog');
    await expect(deleteDialog).toContainText(
      `Are you sure you want to delete ${cleanCopiedName}? This action cannot be undone.`,
    );
    await deleteDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(deleteDialog).toHaveCount(0);
    await expect(page.locator('#draft-switcher')).toContainText('(Copy)');

    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('#draft-switcher')).not.toContainText('(Copy)');

    // 4. Registration Workspace
    await page.getByRole('link', { name: 'Registration' }).click();
    await expect(page).toHaveURL(/\/register/);
    await expect(page.getByText(/Coursekit never accesses, automates/i)).toBeVisible();

    await page.getByRole('button', { name: 'Start Registration' }).click();
    await expect(page.getByText(/set it as your Main timetable/i)).toBeVisible();

    // Click Unavailable? on a planned section to see alternative suggestions side-by-side
    const unavailBtns = page.getByRole('button', { name: 'Unavailable?' });
    await unavailBtns.first().click();
    await expect(page.getByText(/Compatible Alternatives/i).first()).toBeVisible();

    // Click Course Unavailable? to test swapping via Extra Courses & Friends' courses
    const courseUnavailBtns = page.getByRole('button', { name: /Course Unavailable\?/i });
    await courseUnavailBtns.first().click();
    await expect(page.getByText('Course Swap Options')).toBeVisible();

    // Mark CS F241 P4 registered in Registration mode and verify Builder prevents replacing it
    const regCs241Btn = page
      .locator('.rounded-xl', { hasText: 'CS F241' })
      .getByRole('button', { name: /^P4\b/i });
    await regCs241Btn.click();
    await expect(regCs241Btn.locator('..')).toHaveClass(/border-emerald-400/);
    await page.getByRole('link', { name: 'Timetable Builder' }).click();
    await expect(page).toHaveURL(/\/builder/);
    await page.getByPlaceholder(/Code or title/i).fill('CS F241');
    await page.getByRole('button', { name: /CS F241/i }).first().click();
    await expect(sidebar.getByRole('checkbox', { name: /^P4\b.*Registered \(Locked\)/i })).toBeChecked();
    await sidebar.getByRole('checkbox', { name: /^P3\b/i }).click();
    await expect(page.getByRole('alert')).toContainText(
      /Confirmed registered section CS F241 P4 cannot be replaced/i,
    );
    await expect(sidebar.getByRole('checkbox', { name: /^P4\b/i })).toBeChecked();

    // 5. Social: search by partial name, 4-digit suffix, view mutual friend 4-9101 and private user 3-9318
    await page.getByRole('link', { name: 'Social' }).click();
    await expect(page).toHaveURL(/\/social/);
    const searchInput = page.getByPlaceholder(/Search by name, username, or ID/i);
    await searchInput.fill('aarav');
    await expect(page.getByText('Aarav Sharma').first()).toBeVisible();
    await expect(page.getByText('4-9101').first()).toBeVisible();
    await searchInput.fill('9101');
    await page.getByTestId('view-4-9101').click();
    await expect(page.getByText('Sharing main timetable and drafts')).toBeVisible();
    await expect(page.locator('table').getByText('Same section').first()).toBeVisible();

    // Check restricted user 3-9318
    await searchInput.fill('3-9318');
    await page.getByTestId('view-3-9318').click();
    await expect(page.getByText(/Access Restricted/i)).toBeVisible();

    // 6. Settings: switch privacy to No one and verify persistence + Dark mode toggle
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/\/settings/);
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);
    await page.getByTestId('theme-toggle').click();
    await expect(page.locator('html')).not.toHaveClass(/dark/);

    await page.getByRole('button', { name: /No one/i }).click();
    await page.getByRole('button', { name: /Save Settings/i }).click();
    await expect(page.getByText(/Academic profile and privacy settings saved/i)).toBeVisible();
  });

  test('mobile viewports (320px & 390px) have no Social overflow and keep Catalogue Plan in Builder visible', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: /5-9047/i }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });

      // Social: open shared timetable and assert zero horizontal overflow
      await page.goto('/social');
      await page.getByTestId('view-4-9101').click();
      await expect(page.getByText('Sharing main timetable and drafts')).toBeVisible();
      const socialOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(socialOverflow).toBe(false);

      // Catalogue: expand BITS U104 and assert Plan in Builder remains visible & clickable without truncation overflow
      await page.goto('/catalogue');
      await page.getByPlaceholder(/Search by course code/i).fill('BITS U104');
      await page.getByText('BITS U104').first().click();
      await expect(page.getByText('Mid-Semester Exam')).toBeVisible();
      const planLink = page.locator('a[href*="/builder?add=BITS"]').first();
      await expect(planLink).toBeVisible();
      const box = await planLink.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await planLink.click();
      await expect(page).toHaveURL(/\/builder\?add=BITS/);

      // Builder: ensure separated Exam Schedule Summary renders without document horizontal overflow
      await expect(page.getByTestId('exam-schedule-summary')).toBeVisible();
      const builderOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(builderOverflow).toBe(false);
    }
  });
});
