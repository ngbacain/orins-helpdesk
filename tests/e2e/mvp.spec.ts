import { test, expect, type Page, type TestInfo } from '@playwright/test';
import { png, syntheticCredentials } from '../support/fixture.js';
import { startBrowserFixture } from './server.js';

let fixture: Awaited<ReturnType<typeof startBrowserFixture>>;
test.beforeEach(async () => { fixture = await startBrowserFixture(); });
test.afterEach(async () => { await fixture?.app.close(); });

async function login(page: Page, user: string, crew = false, password = fixture.credentials.password) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(user + '@contoh.invalid');
  await page.getByLabel('Kata sandi').fill(password);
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

test('B1 tautan detail bertahan saat refresh dan kembali ke antrean dengan Back', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await login(page, 'outlet-a', true);
    const create = await page.request.post('/api/v1/tickets', { headers: { 'Idempotency-Key': 'browser-route-red' },
      data: { categoryId: 'outlet-incident', title: 'CONTOH detail browser', description: 'CONTOH' } });
    expect(create.status()).toBe(201);
    const { id } = await create.json() as { id: string };
    await page.reload();
    await page.getByRole('button', { name: /CONTOH detail browser/ }).click();
    await expect(page).toHaveURL('/tickets/' + id);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'CONTOH detail browser' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Tiket', exact: true })).toBeVisible();
  } finally { await page.close(); }
});

test('B2 admin mengatur master melalui field dan dropdown', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await login(page, 'admin');
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    await page.getByRole('combobox', { name: 'Jenis konfigurasi' }).selectOption('outlets');
    await expect(page.getByRole('combobox', { name: 'Area', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Kode', exact: true }).fill('contoh-outlet-e2e');
    await page.getByRole('textbox', { name: 'Nama', exact: true }).fill('CONTOH Outlet Form');
    await page.getByRole('combobox', { name: 'Area', exact: true }).selectOption('area-a');
    await page.getByRole('button', { name: 'Simpan konfigurasi' }).click();
    await expect(page.getByText('Konfigurasi tersimpan.', { exact: true })).toBeVisible();
  } finally { await page.close(); }
});

test('A1 badge IT mengambil hitungan baru sendiri dan notifikasi punya tautan tiket', async ({ browser }) => {
  const adminView = await browser.newPage({ baseURL: fixture.url });
  const crewView = await browser.newPage({ baseURL: fixture.url });
  try {
    await adminView.clock.install();
    await login(adminView, 'agent');
    await expect(adminView.getByRole('button', { name: 'Notifikasi, 0 belum dibaca' })).toBeVisible();
    await login(crewView, 'outlet-a', true);
    const submitted = await crewView.request.post('/api/v1/tickets', { headers: { 'Idempotency-Key': 'inbox-test-new' },
      data: { categoryId: 'outlet-incident', title: 'CONTOH Notifikasi Poll', description: 'CONTOH' } });
    expect(submitted.status()).toBe(201);
    const { id, number } = await submitted.json() as { id: string; number: string };
    await adminView.clock.fastForward(45000);
    await adminView.getByRole('button', { name: 'Notifikasi, 1 belum dibaca' }).click();
    const link = adminView.getByRole('link', { name: new RegExp(number) });
    await expect(link).toHaveAttribute('href', '/tickets/' + id);
    await link.click();
    await expect(adminView.getByRole('heading', { name: 'CONTOH Notifikasi Poll' })).toBeVisible();
    await expect(adminView.getByRole('button', { name: 'Notifikasi, 0 belum dibaca' })).toBeVisible();
  } finally { await Promise.all([adminView.close(), crewView.close()]); }
});

test('B4/B5 crew mengirim insiden lewat kategori ikon, foto dan satu kalimat', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await login(page, 'outlet-a', true);
    await page.getByRole('button', { name: 'Buat tiket', exact: true }).click();
    const category = page.getByRole('button', { name: 'CONTOH IT Outlet', exact: true });
    await expect(category.locator('[aria-hidden=true]')).toBeVisible();
    await category.click();
    await expect(page.getByRole('textbox', { name: 'Judul', exact: true })).toHaveCount(0);
    await page.getByLabel('Foto pendukung').setInputFiles({ name: 'contoh.png', mimeType: 'image/png', buffer: png });
    await page.getByRole('textbox', { name: 'Detail masalah', exact: true }).fill('CONTOH modem tidak menyala');
    await page.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'CONTOH modem tidak menyala' })).toBeVisible();
    await expect(page.getByTestId('ticket-state').locator('[aria-hidden=true]')).toHaveCount(2);
  } finally { await page.close(); }
});

test('Buka Menu dan Tutup Menu membuat judul otomatis', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await login(page, 'outlet-a', true);
    for (const name of ['Buka Menu', 'Tutup Menu']) {
      await page.getByRole('button', { name: 'Buat tiket', exact: true }).click();
      const category = page.getByRole('button', { name, exact: true });
      await expect(category.locator('[aria-hidden=true]')).toBeVisible();
      await category.click();
      await expect(page.getByRole('textbox', { name: 'Judul', exact: true })).toHaveCount(0);
      await page.getByLabel('Detail masalah', { exact: true }).fill('CONTOH menu kopi');
      await page.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Tiket', exact: true }).click();
    }
  } finally { await page.close(); }
});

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
    await crew.getByRole('button', { name: 'Void Transaksi', exact: true }).click();
    await expect(crew.getByLabel('Pelapor', { exact: true })).toHaveValue('CONTOH Crew A');
    await expect(crew.getByRole('textbox', { name: 'Judul', exact: true })).toHaveCount(0);
    await crew.getByRole('combobox', { name: 'Jenis Void', exact: true }).selectOption('replace');
    const form = crew.locator('.form-panel form');
    const fieldOrder = await form.locator('[name="pic"], [name="channel"], [name="voidKind"], [name="voidNo"], [name="void"], [name="replacementNo"], [name="replacement"], [name="description"]')
      .evaluateAll(elements => elements.map(element => element.getAttribute('name')));
    expect(fieldOrder).toEqual(['pic', 'channel', 'voidKind', 'voidNo', 'void', 'replacementNo', 'replacement', 'description']);
    await expect(form.getByText('Unggah foto', { exact: true })).toHaveCount(2);
    await crew.getByRole('combobox', { name: 'Jenis Void', exact: true }).selectOption('cancel');
    await crew.getByLabel('Bukti transaksi Void').setInputFiles({ name: 'contoh.png', mimeType: 'image/png', buffer: png });
    await expect(form.getByRole('img', { name: 'Pratinjau Bukti transaksi Void', exact: true })).toBeVisible();
    await crew.getByLabel('Detail masalah', { exact: true }).fill('CONTOH pesanan Takeaway dibatalkan');
    await crew.getByLabel('Nomor transaksi Void').fill('SM90001');
    await capture(crew, 'formulir-void', info);
    await crew.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
    await expect(crew.getByRole('heading', { name: 'Void Transaksi · SM90001' })).toBeVisible();
    await expect(crew.getByText('P2 · Menunggu Approval', { exact: true })).toBeVisible();
    await expect(crew.getByText(/Nama Outlet: CONTOH Outlet A/)).toBeVisible();
    await expect(crew.getByRole('img', { name: 'Bukti tiket' })).toBeVisible();

    const sa = await saContext.newPage();
    await login(sa, 'sa-a');
    await sa.getByRole('button', { name: 'Approval', exact: true }).click();
    await expect(sa.getByRole('button', { name: /Void Transaksi · SM90001.*Pelapor: CONTOH Crew A/ })).toBeVisible();
    await capture(sa, 'approval', info);
    await sa.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await sa.getByRole('button', { name: 'Setujui', exact: true }).click();
    await sa.getByRole('dialog').getByRole('button', { name: 'Setujui', exact: true }).click();
    await expect(sa.getByText('P2 · Baru', { exact: true })).toBeVisible();

    const supervisor = await itContext.newPage();
    await login(supervisor, 'it-supervisor');
    await expect(supervisor.getByRole('columnheader', { name: 'Pelapor' })).toBeVisible();
    await expect(supervisor.getByRole('row', { name: /Void Transaksi · SM90001/ })
      .getByRole('cell', { name: 'CONTOH Crew A', exact: true })).toBeVisible();
    await capture(supervisor, 'antrean-it', info);
    await supervisor.getByRole('button', { name: 'Kanban', exact: true }).click();
    await expect(supervisor.getByRole('heading', { name: 'Baru', exact: true })).toBeVisible();
    await expect(supervisor.getByRole('button', { name: /Void Transaksi · SM90001.*Pelapor: CONTOH Crew A/ })).toBeVisible();
    await supervisor.getByRole('button', { name: 'Tabel', exact: true }).click();
    await supervisor.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await supervisor.getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await supervisor.getByRole('combobox', { name: 'Agent IT', exact: true }).selectOption('agent');
    await supervisor.getByRole('dialog').getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await expect(supervisor.getByText('P2 · Ditugaskan', { exact: true })).toBeVisible();

    const agent = await agentContext.newPage();
    await login(agent, 'agent');
    await agent.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await agent.getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await agent.getByRole('dialog').getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await agent.getByRole('button', { name: 'Selesaikan', exact: true }).click();
    await agent.getByLabel('Solusi', { exact: true }).fill('CONTOH transaksi berhasil dibatalkan');
    await agent.getByRole('dialog').getByRole('button', { name: 'Selesaikan', exact: true }).click();
    await expect(agent.getByText('P2 · Selesai', { exact: true })).toBeVisible();

    await crew.getByRole('button', { name: 'Tiket', exact: true }).click();
    await crew.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await crew.getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await crew.getByRole('combobox', { name: 'Identitas SO', exact: true }).selectOption('so-demo');
    await crew.getByLabel('PIN SO', { exact: true }).fill(fixture.credentials.soPin);
    await crew.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await crew.getByLabel('PIN SO baru', { exact: true }).fill(fixture.credentials.crewPin);
    await crew.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await expect(crew.getByText('P2 · Ditutup', { exact: true })).toBeVisible();

    await capture(crew, 'tiket', info);
  } finally {
    await Promise.all([outletContext.close(), saContext.close(), itContext.close(), agentContext.close()]);
  }
});

test('admin membuat akun office, pelapor mengoreksi solusi lalu mengonfirmasi, dan rekan tidak dapat membaca bukti', async ({ browser }, info) => {
  const contexts = await Promise.all(Array.from({ length: 5 }, () => browser.newContext({ baseURL: fixture.url })));
  const [admin, office, peer, supervisor, agent] = await Promise.all(contexts.map(context => context.newPage()));
  try {
    await login(admin!, 'admin');
    await admin!.getByRole('button', { name: 'Admin', exact: true }).click();
    async function configure(resource: string, payload: object) {
      await admin!.getByRole('combobox', { name: 'Jenis konfigurasi' }).selectOption(resource);
      const data = payload as Record<string, string>;
      await admin!.getByRole('textbox', { name: 'Kode', exact: true }).fill(data.id!);
      await admin!.getByRole('textbox', { name: 'Nama', exact: true }).fill(data.name ?? data.displayName!);
      if (resource === 'accounts') {
        await admin!.getByLabel('Email', { exact: true }).fill(data.email!);
        await admin!.getByRole('combobox', { name: 'Role', exact: true }).selectOption(data.role!);
        await admin!.getByRole('combobox', { name: 'Departemen', exact: true }).selectOption(data.departmentId!);
        await admin!.getByLabel('Kata sandi', { exact: true }).fill(data.password!);
      }
      await admin!.getByRole('button', { name: 'Simpan konfigurasi' }).click();
      await expect(admin!.getByText('Konfigurasi tersimpan.', { exact: true })).toBeVisible();
    }
    await configure('departments', { id: 'office-e2e', name: 'CONTOH Departemen Office E2E' });
    const users = ['office-pelapor-e2e', 'office-rekan-e2e'].map(id => ({
      id, email: id + '@contoh.invalid', displayName: 'CONTOH ' + id, role: 'office',
      departmentId: 'office-e2e', password: syntheticCredentials().password,
    }));
    for (const user of users) await configure('accounts', user);
    await login(office!, users[0]!.id, false, users[0]!.password);
    await office!.getByRole('button', { name: 'Buat tiket', exact: true }).click();
    await expect(office!.getByLabel('Pelapor', { exact: true })).toHaveValue('CONTOH office-pelapor-e2e');
    await expect(office!.getByRole('textbox', { name: 'Departemen', exact: true })).toHaveValue('CONTOH Departemen Office E2E');
    const categories = office!.getByRole('combobox', { name: 'Kategori', exact: true });
    await expect(categories.getByRole('option')).toHaveCount(2);
    await categories.selectOption('office-incident');
    await office!.getByLabel('Foto pendukung').setInputFiles({ name: 'contoh.png', mimeType: 'image/png', buffer: png });
    await office!.getByLabel('Judul', { exact: true }).fill('CONTOH Printer Office E2E');
    await office!.getByLabel('Detail masalah', { exact: true }).fill('CONTOH printer office tidak mencetak');
    const submission = office!.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/v1/tickets'));
    await office!.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
    const submitted = await submission;
    expect(submitted.status()).toBe(201);
    const submittedTicket = await submitted.json() as { id: string };
    await expect(office!.getByText('CONTOH Departemen Office E2E', { exact: false })).toBeVisible();
    await expect(office!.locator('.ticket-meta').getByText('CONTOH office-pelapor-e2e', { exact: true })).toBeVisible();
    const privateLink = await office!.getByRole('img', { name: 'Bukti tiket' }).getAttribute('src');
    expect(privateLink).toBeTruthy();

    await login(peer!, users[1]!.id, false, users[1]!.password);
    await expect(peer!.getByText('Belum ada tiket pada daftar ini.')).toBeVisible();
    expect((await peer!.request.get(`/api/v1/tickets/${submittedTicket.id}`)).status()).toBe(404);
    expect((await peer!.request.get(privateLink!)).status()).toBe(404);

    await login(supervisor!, 'it-supervisor');
    await expect(supervisor!.getByRole('row', { name: /CONTOH Printer Office E2E/ })
      .getByRole('cell', { name: 'CONTOH office-pelapor-e2e', exact: true })).toBeVisible();
    await supervisor!.getByRole('button', { name: 'CONTOH Printer Office E2E', exact: true }).click();
    await supervisor!.getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await supervisor!.getByRole('combobox', { name: 'Agent IT', exact: true }).selectOption('agent');
    await supervisor!.getByRole('dialog').getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await expect(supervisor!.getByText('P3 · Ditugaskan', { exact: true })).toBeVisible();

    await login(agent!, 'agent');
    await agent!.getByRole('button', { name: 'CONTOH Printer Office E2E', exact: true }).click();
    await agent!.getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await agent!.getByRole('dialog').getByRole('button', { name: 'Mulai proses', exact: true }).click();
    await resolveOffice('CONTOH restart printer');
    await openTicket(office!);
    await office!.getByRole('button', { name: 'Masalah belum beres', exact: true }).click();
    const dialog = office!.getByRole('dialog');
    await expect(dialog.getByLabel('Alasan')).toHaveJSProperty('required', true);
    await dialog.getByLabel('Alasan').fill('CONTOH hasil cetak masih kosong');
    await dialog.getByRole('button', { name: 'Masalah belum beres', exact: true }).click();
    await expect(office!.getByText('P3 · Diproses', { exact: true })).toBeVisible();
    await openTicket(agent!);
    await resolveOffice('CONTOH ganti toner dan cetak uji');
    await openTicket(office!);
    await expect(office!.getByText('P3 · Selesai', { exact: true })).toBeVisible();
    await office!.getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await expect(office!.getByRole('dialog').getByLabel('PIN SO')).toHaveCount(0);
    await office!.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await expect(office!.getByText('P3 · Ditutup', { exact: true })).toBeVisible();
    await capture(office!, 'tiket-office', info);

    async function resolveOffice(solution: string) {
      await agent!.getByRole('button', { name: 'Selesaikan', exact: true }).click();
      await agent!.getByLabel('Solusi', { exact: true }).fill(solution);
      await agent!.getByRole('dialog').getByRole('button', { name: 'Selesaikan', exact: true }).click();
      await expect(agent!.getByText('P3 · Selesai', { exact: true })).toBeVisible();
    }
    async function openTicket(page: Page) {
      await page.getByRole('button', { name: 'Tiket', exact: true }).click();
      await page.getByRole('button', { name: /CONTOH Printer Office E2E/ }).click();
    }
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
