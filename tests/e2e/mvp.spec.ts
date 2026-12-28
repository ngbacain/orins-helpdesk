import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { png } from '../support/fixture.js';
import { startBrowserFixture } from './server.js';

let fixture: Awaited<ReturnType<typeof startBrowserFixture>>;
test.beforeAll(async () => { fixture = await startBrowserFixture(); });
test.afterAll(async () => { await fixture?.app.close(); });

async function login(page: Page, user: string, crew = false) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(user + '@contoh.invalid');
  await page.getByLabel('Kata sandi').fill(fixture.credentials.password);
  await page.getByRole('button', { name: 'Masuk', exact: true }).click();
  if (crew) {
    await page.getByRole('combobox', { name: 'Identitas', exact: true }).selectOption('crew-a:crew');
    await page.getByLabel('PIN', { exact: true }).fill(fixture.credentials.crewPin);
    await page.getByRole('button', { name: 'Lanjutkan', exact: true }).click();
  }
  await expect(page.getByRole('navigation', { name: 'Navigasi utama' })).toBeVisible();
}

async function capture(page: Page, name: string, info: TestInfo) {
  const original = page.viewportSize();
  if (await page.getByRole('button', { name: 'Tema terang', exact: true }).count()) {
    await page.getByRole('button', { name: 'Tema terang', exact: true }).click();
  }
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 920 });
    await page.screenshot({ path: info.outputPath(`${name}-${width}-terang.png`), fullPage: true });
    await page.getByRole('button', { name: 'Tema gelap', exact: true }).click();
    await page.screenshot({ path: info.outputPath(`${name}-${width}-gelap.png`), fullPage: true });
    await page.getByRole('button', { name: 'Tema terang', exact: true }).click();
  }
  if (original) await page.setViewportSize(original);
}

test('crew mengajukan Void, SA menyetujui, IT menyelesaikan, dan SO mengonfirmasi', async ({ browser }, info) => {
  const outletContext = await browser.newContext({ baseURL: fixture.url, viewport: { width: 360, height: 800 }, colorScheme: 'light' });
  const saContext = await browser.newContext({ baseURL: fixture.url });
  const itContext = await browser.newContext({ baseURL: fixture.url });
  const agentContext = await browser.newContext({ baseURL: fixture.url });
  try {
    const crew = await outletContext.newPage();
    await login(crew, 'outlet-a', true);
    await expect(crew.getByRole('heading', { name: 'Tiket', exact: true })).toBeVisible();
    await capture(crew, 'portal', info);
    await crew.getByRole('button', { name: 'Buat tiket', exact: true }).click();
    await crew.getByRole('combobox', { name: 'Kategori', exact: true }).selectOption('pos-void');
    await capture(crew, 'formulir-void', info);
    await crew.getByLabel('Bukti transaksi Void').setInputFiles({ name: 'contoh.png', mimeType: 'image/png', buffer: png });
    await crew.getByLabel('Judul', { exact: true }).fill('CONTOH Void E2E');
    await crew.getByLabel('Detail masalah', { exact: true }).fill('CONTOH pesanan Takeaway dibatalkan');
    await crew.getByLabel('Nomor transaksi Void').fill('SM90001');
    await crew.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
    await expect(crew.getByRole('heading', { name: 'CONTOH Void E2E' })).toBeVisible();
    await expect(crew.getByText('P2 · Menunggu Approval', { exact: true })).toBeVisible();
    await expect(crew.getByText(/Nama Outlet: CONTOH Outlet A/)).toBeVisible();
    await expect(crew.getByRole('img', { name: 'Bukti tiket' })).toBeVisible();

    const sa = await saContext.newPage();
    await login(sa, 'sa-a');
    await sa.getByRole('button', { name: 'Approval', exact: true }).click();
    await expect(sa.getByRole('button', { name: /CONTOH Void E2E/ })).toBeVisible();
    await capture(sa, 'approval', info);
    await sa.getByRole('button', { name: /CONTOH Void E2E/ }).click();
    await sa.getByRole('button', { name: 'Setujui', exact: true }).click();
    await sa.getByRole('dialog').getByRole('button', { name: 'Setujui', exact: true }).click();
    await expect(sa.getByText('P2 · Baru', { exact: true })).toBeVisible();

    const supervisor = await itContext.newPage();
    await login(supervisor, 'it-supervisor');
    await expect(supervisor.getByRole('button', { name: /CONTOH Void E2E/ })).toBeVisible();
    await capture(supervisor, 'antrean-it', info);
    await supervisor.getByRole('button', { name: 'Kanban', exact: true }).click();
    await expect(supervisor.getByRole('heading', { name: 'Baru', exact: true })).toBeVisible();
    await supervisor.getByRole('button', { name: 'Tabel', exact: true }).click();
    await supervisor.getByRole('button', { name: /CONTOH Void E2E/ }).click();
    await supervisor.getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await supervisor.getByRole('combobox', { name: 'Agent IT', exact: true }).selectOption('agent');
    await supervisor.getByRole('dialog').getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await expect(supervisor.getByText('P2 · Ditugaskan', { exact: true })).toBeVisible();

    const agent = await agentContext.newPage();
    await login(agent, 'agent');
    await agent.getByRole('button', { name: /CONTOH Void E2E/ }).click();
    await agent.getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await agent.getByRole('dialog').getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await agent.getByRole('button', { name: 'Selesaikan', exact: true }).click();
    await agent.getByLabel('Solusi', { exact: true }).fill('CONTOH transaksi berhasil dibatalkan');
    await agent.getByRole('dialog').getByRole('button', { name: 'Selesaikan', exact: true }).click();
    await expect(agent.getByText('P2 · Selesai', { exact: true })).toBeVisible();

    await crew.getByRole('button', { name: 'Tiket', exact: true }).click();
    await crew.getByRole('button', { name: /CONTOH Void E2E/ }).click();
    await crew.getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await crew.getByRole('combobox', { name: 'Identitas SO', exact: true }).selectOption('so-demo');
    await crew.getByLabel('PIN SO', { exact: true }).fill(fixture.credentials.soPin);
    await crew.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await expect(crew.getByText('P2 · Ditutup', { exact: true })).toBeVisible();

    await capture(crew, 'tiket', info);
  } finally {
    await Promise.all([outletContext.close(), saContext.close(), itContext.close(), agentContext.close()]);
  }
});
