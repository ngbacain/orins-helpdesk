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
    if (page.viewportSize()!.width < 600) {
      await page.getByRole('button', { name: /Identitas/ }).click();
      await page.getByRole('option', { name: 'CONTOH Crew A (Crew)', exact: false }).click();
    } else await page.getByRole('combobox', { name: 'Identitas', exact: true }).selectOption('crew-a:crew');
    await page.getByLabel('PIN', { exact: true }).fill(fixture.credentials.crewPin);
    await page.getByRole('button', { name: 'Lanjutkan', exact: true }).click();
  }
  await expect(page.getByRole('navigation', { name: 'Navigasi utama' })).toBeVisible();
}

async function capture(page: Page, name: string, info: TestInfo, theme = 'light') {
  const original = page.viewportSize();
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 920 });
    await expect(page.locator('body')).toHaveCSS('color-scheme', theme);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await checkContrast(page);
    const mode = theme === 'dark' ? 'gelap' : 'terang';
    await page.screenshot({ path: info.outputPath(`${name}-${width}-${mode}.png`), fullPage: true, animations: 'disabled' });
  }
  if (original) await page.setViewportSize(original);
}

async function checkContrast(page: Page) {
  const ratios = await page.evaluate(() => {
    const theme = getComputedStyle(document.body);
    const luminance = (token: string) => {
      const hex = theme.getPropertyValue(token).trim().slice(1);
      const rgb = [0, 2, 4].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return rgb[0]! * .2126 + rgb[1]! * .7152 + rgb[2]! * .0722;
    };
    const pairs = [['--on-surface', '--surface'], ['--on-surface-variant', '--surface'], ['--on-primary', '--primary'],
      ['--on-primary-container', '--primary-container'], ['--glass-on-yellow', '--glass-yellow'], ['--status-good', '--surface'],
      ['--status-wait', '--surface'], ['--status-stop', '--surface'], ['--on-surface', '--glass-solid'],
      ['--on-surface-variant', '--glass-solid'], ['--on-error-container', '--error-container'],
      ['--on-secondary-container', '--secondary-container'], ['--glass-cream-ink', '--glass-cream']];
    return pairs.map(([text, background]) => {
      const levels = [luminance(text!), luminance(background!)];
      return { pair: `${text} ${background}`, ratio: (Math.max(...levels) + .05) / (Math.min(...levels) + .05) };
    });
  });
  for (const { pair, ratio } of ratios) expect(ratio, pair).toBeGreaterThanOrEqual(4.5);
}

test('B1 tautan detail bertahan saat refresh dan kembali ke antrean dengan Back', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await login(page, 'outlet-a', true);
    const favicon = await page.locator('link[rel="icon"]').getAttribute('href');
    const iconResponse = await page.request.get(favicon!);
    expect(iconResponse.ok()).toBe(true);
    expect(iconResponse.headers()['content-type']).toMatch(/^image\/png/);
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

test('B2 admin mengatur master melalui field dan dropdown', async ({ browser }, info) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    const adminChunks: string[] = [];
    page.on('request', request => {
      if (/\/assets\/admin-.*\.js$/.test(request.url())) adminChunks.push(request.url());
    });
    await login(page, 'admin');
    expect(adminChunks).toHaveLength(0);
    await page.getByRole('button', { name: 'Admin', exact: true }).click();
    await page.getByRole('combobox', { name: 'Jenis konfigurasi' }).selectOption('outlets');
    expect(adminChunks).toHaveLength(1);
    await expect(page.getByRole('combobox', { name: 'Area', exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Kode', exact: true }).fill('contoh-outlet-e2e');
    await page.getByRole('textbox', { name: 'Nama', exact: true }).fill('CONTOH Outlet Form');
    await page.getByRole('combobox', { name: 'Area', exact: true }).selectOption('area-a');
    await page.getByRole('button', { name: 'Simpan konfigurasi' }).click();
    await expect(page.getByText('Konfigurasi tersimpan.', { exact: true })).toBeVisible();
    await capture(page, 'admin', info);
    await page.getByRole('button', { name: 'Tema gelap', exact: true }).click();
    await capture(page, 'admin', info, 'dark');
    await page.getByRole('button', { name: 'Akun saya' }).click();
    await page.getByRole('menuitem', { name: 'Kredensial' }).click();
    await expect(page.getByRole('heading', { name: 'Kredensial' })).toBeVisible();
    await capture(page, 'kredensial', info, 'dark');
  } finally { await page.close(); }
});

test('A1 lonceng di header menandai notifikasi belum dibaca dan membuka tautan tiket', async ({ browser }, info) => {
  const adminView = await browser.newPage({ baseURL: fixture.url });
  const crewView = await browser.newPage({ baseURL: fixture.url });
  try {
    await adminView.clock.install();
    await login(adminView, 'agent');
    const header = adminView.getByRole('banner');
    const bell = header.getByRole('button', { name: /^Notifikasi,/ });
    const dot = bell.locator('.notification-dot');
    await expect(bell).toHaveAccessibleName('Notifikasi, 0 belum dibaca');
    await expect(bell).toHaveText('');
    await expect(dot).toHaveCount(0);
    await expect(adminView.getByRole('navigation').getByRole('button', { name: /Notifikasi/ })).toHaveCount(0);
    await expect(header.getByRole('button', { name: 'Akun saya' })).toHaveText('');
    await login(crewView, 'outlet-a', true);
    const submitted = await crewView.request.post('/api/v1/tickets', { headers: { 'Idempotency-Key': 'inbox-test-new' },
      data: { categoryId: 'outlet-incident', title: 'CONTOH Notifikasi Poll', description: 'CONTOH' } });
    expect(submitted.status()).toBe(201);
    const { id, number } = await submitted.json() as { id: string; number: string };
    await adminView.clock.fastForward(45000);
    await expect(bell).toHaveAccessibleName('Notifikasi, 1 belum dibaca');
    await expect(dot).toBeVisible();
    await bell.click();
    const preview = adminView.getByRole('dialog', { name: 'Notifikasi' });
    const notification = preview.getByRole('button', { name: new RegExp(number) });
    await expect(notification).toBeVisible();
    await expect(adminView).toHaveURL('/');
    await capture(adminView, 'pratinjau-notifikasi', info);
    await notification.click();
    await expect(preview).toHaveCount(0);
    await expect(adminView).toHaveURL('/?halaman=inbox');
    await expect(bell).toHaveAttribute('aria-current', 'page');
    const link = adminView.getByRole('link', { name: new RegExp(number) });
    await expect(link).toHaveAttribute('href', '/tickets/' + id);
    await capture(adminView, 'notifikasi', info);
    await link.click();
    await expect(adminView.getByRole('heading', { name: 'CONTOH Notifikasi Poll' })).toBeVisible();
    await expect(bell).toHaveAccessibleName('Notifikasi, 0 belum dibaca');
    await expect(dot).toHaveCount(0);
  } finally { await Promise.all([adminView.close(), crewView.close()]); }
});

test('bahasa Inggris dapat dipilih sebelum masuk dan bahasa Indonesia dari profil', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url });
  try {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'Bahasa' }).selectOption('en');
    await expect(page.getByRole('heading', { name: 'Sign in to Orins Helpdesk' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    expect(await page.evaluate(async () => (await document.fonts.load('16px "Lexend Variable"')).length)).toBeGreaterThan(0);
    await page.getByLabel('Email', { exact: true }).fill('agent@contoh.invalid');
    await page.getByLabel('Password', { exact: true }).fill(fixture.credentials.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'IT queue' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'IT queue' })).toBeVisible();
    await page.getByRole('button', { name: 'My account' }).click();
    await page.getByRole('menuitemradio', { name: 'Bahasa Indonesia' }).click();
    await expect(page.getByRole('heading', { name: 'Antrean IT' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'id');
  } finally { await page.close(); }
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

test('combobox outlet mencari 225 opsi dan terbuka sebagai bottom sheet di HP', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url, viewport: { width: 360, height: 800 } });
  try {
    await page.route('**/api/v1/outlets', route => route.fulfill({ json: Array.from({ length: 225 }, (_, index) => ({
      id: `outlet-contoh-${index + 1}`, name: `CONTOH Outlet ${index + 1}`,
    })) }));
    await login(page, 'it-supervisor');
    await expect(page.locator('html')).not.toHaveClass(/\blenis\b/);
    const outlet = page.getByRole('combobox', { name: 'Outlet', exact: true });
    await outlet.fill('CONTOH Outlet 225');
    const option = page.getByRole('option', { name: 'CONTOH Outlet 225', exact: true });
    await expect(option).toBeVisible();
    const bounds = await page.locator('.choice-popover').boundingBox();
    expect(bounds?.width).toBe(360);
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeCloseTo(800, 0);
    await outlet.press('ArrowDown');
    await outlet.press('Enter');
    await expect(outlet).toHaveValue('CONTOH Outlet 225');
    await expect(option).toHaveCount(0);
  } finally { await page.close(); }
});

test('antrean IT tetap selebar 360 px sebelum React menerima perubahan breakpoint', async ({ browser }) => {
  const page = await browser.newPage({ baseURL: fixture.url, viewport: { width: 1440, height: 900 } });
  try {
    const queueChunks: string[] = [];
    page.on('request', request => {
      if (/\/assets\/ticket-list-.*\.js$/.test(request.url())) queueChunks.push(request.url());
    });
    await page.addInitScript(() => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => {
        const media = matchMedia(query);
        // Model the frame where CSS has resized and the component has not re-rendered.
        if (query === '(max-width: 599px)') media.addEventListener = () => {};
        return media;
      };
    });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Masuk', exact: true })).toBeVisible();
    expect(queueChunks).toHaveLength(0);
    await login(page, 'it-supervisor');
    await expect(page.getByRole('heading', { name: 'Antrean IT', exact: true })).toBeVisible();
    expect(queueChunks).toHaveLength(1);
    await expect(page.getByRole('button', { name: /Cari tiket atau buka halaman/ })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 800 });
    const layout = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      headerControls: [...document.querySelectorAll('header button')].flatMap(button => {
        const right = button.getBoundingClientRect().right;
        return right > window.innerWidth ? [{ name: button.textContent, right: Math.round(right) }] : [];
      }),
    }));
    expect(layout.width, JSON.stringify(layout.headerControls)).toBeLessThanOrEqual(360);
    await expect(page.getByRole('button', { name: 'Akun saya' })).toBeVisible();
  } finally { await page.close(); }
});

test('glass pada login dan beranda crew mendukung dua tema dan HP tanpa blur', async ({ browser }, info) => {
  const page = await browser.newPage({
    baseURL: fixture.url, viewport: { width: 1440, height: 920 }, colorScheme: 'dark', reducedMotion: 'reduce',
  });
  try {
    const theme = page.getByRole('button', { name: 'Tema gelap', exact: true });
    const captureGlass = async (screen: string, surface: string, appearance: 'light' | 'dark') => {
      for (const width of [360, 1440]) {
        await page.setViewportSize({ width, height: 920 });
        await expect(page.locator('body')).toHaveCSS('color-scheme', appearance);
        if (width === 360) await expect(page.locator(surface)).toHaveCSS('backdrop-filter', 'none');
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await checkContrast(page);
        await page.screenshot({ path: info.outputPath(`${screen}-${width}-${appearance}.png`), animations: 'disabled' });
      }
    };
    await page.goto('/');
    await expect(theme).toHaveAttribute('aria-pressed', 'false');
    await captureGlass('login', '.glass-login-layout', 'light');
    await theme.click();
    await captureGlass('login', '.glass-login-layout', 'dark');
    await theme.click();
    await login(page, 'outlet-a', true);
    for (const title of ['CONTOH Printer struk tidak mencetak', 'CONTOH Koneksi kasir terputus', 'CONTOH Tablet pesanan perlu diperiksa']) {
      const result = await page.request.post('/api/v1/tickets', {
        headers: { 'Idempotency-Key': title.replaceAll(' ', '-') },
        data: { categoryId: 'outlet-incident', title, description: 'CONTOH laporan outlet' },
      });
      expect(result.status()).toBe(201);
    }
    await page.reload();
    await expect(page.getByRole('button', { name: /CONTOH Printer struk tidak mencetak/ })).toBeVisible();
    await expect(theme).toHaveAttribute('aria-pressed', 'false');
    await captureGlass('crew', '.crew-intro', 'light');
    await theme.click();
    await captureGlass('crew', '.crew-intro', 'dark');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
    await expect(page.locator('.crew-intro')).toHaveCSS('backdrop-filter', 'none');
  } finally { await page.close(); }
});

test('crew mengajukan Void, SA menyetujui, IT menyelesaikan, dan SO mengonfirmasi', async ({ browser }, info) => {
  test.setTimeout(120000);
  const outletContext = await browser.newContext({ baseURL: fixture.url, viewport: { width: 360, height: 800 }, colorScheme: 'dark' });
  const saContext = await browser.newContext({ baseURL: fixture.url });
  const itContext = await browser.newContext({ baseURL: fixture.url });
  const agentContext = await browser.newContext({ baseURL: fixture.url });
  try {
    const crew = await outletContext.newPage();
    await crew.goto('/');
    const loginLogo = crew.getByRole('img', { name: 'Martabak Pizza Orins' });
    await expect(loginLogo).toBeVisible();
    await expect(loginLogo).toHaveJSProperty('naturalWidth', 1280);
    await capture(crew, 'masuk', info);
    await login(crew, 'outlet-a', true);
    await expect(crew.getByRole('heading', { name: 'Tiket', exact: true })).toBeVisible();
    await expect(crew.locator('header img')).toHaveJSProperty('naturalWidth', 1280);
    await crew.getByRole('button', { name: 'Akun saya' }).click();
    await expect(crew.getByRole('menuitem', { name: /Tema (gelap|terang)/ })).toHaveCount(0);
    await crew.keyboard.press('Escape');
    await crew.setViewportSize({ width: 1440, height: 920 });
    await expect(crew.getByRole('button', { name: 'Tema gelap', exact: true })).toHaveAttribute('aria-pressed', 'false');
    const contentBounds = await crew.locator('.crew-board').boundingBox();
    expect(contentBounds!.width).toBeGreaterThanOrEqual(1200);
    await crew.setViewportSize({ width: 360, height: 800 });
    await capture(crew, 'portal', info);
    await crew.getByRole('button', { name: 'Buat tiket', exact: true }).click();
    await crew.getByRole('button', { name: 'Void Transaksi', exact: true }).click();
    await expect(crew.getByRole('button', { name: 'Void Transaksi', exact: true })).toHaveCount(0);
    await expect(crew.getByLabel('Pelapor', { exact: true })).toHaveValue('CONTOH Crew A');
    await expect(crew.getByRole('textbox', { name: 'Judul', exact: true })).toHaveCount(0);
    await crew.getByText('Pengganti transaksi', { exact: true }).click();
    await expect(crew.getByRole('radio', { name: 'Pengganti transaksi', exact: true })).toBeChecked();
    const form = crew.locator('.form-panel form');
    const fieldOrder = await form.locator('[name="pic"], [data-testid="channel"], [data-testid="voidKind"], [name="voidNo"], [name="void"], [name="replacementNo"], [name="replacement"], [name="description"]')
      .evaluateAll(elements => elements.map(element => element.getAttribute('name') ?? element.getAttribute('data-testid')));
    expect(fieldOrder).toEqual(['pic', 'channel', 'voidKind', 'voidNo', 'void', 'replacementNo', 'replacement', 'description']);
    await expect(form.getByText('Unggah foto', { exact: true })).toHaveCount(2);
    await crew.getByText('Batal transaksi', { exact: true }).click();
    const receipt = await browser.newPage({ viewport: { width: 240, height: 168 } });
    await receipt.setContent('<main style="font:16px monospace;color:#24212c;padding:12px;background:#f7f5ed"><b>CONTOH · BUKTI POS</b><hr>SM90001<br>Takeaway<br><hr>Batal transaksi</main>');
    const proof = await receipt.locator('main').screenshot();
    await receipt.close();
    await crew.getByLabel('Bukti transaksi Void').setInputFiles({ name: 'contoh.png', mimeType: 'image/png', buffer: proof });
    await expect(form.getByRole('img', { name: 'Pratinjau Bukti transaksi Void', exact: true })).toBeVisible();
    await crew.getByLabel('Nomor transaksi Void').fill('SM90001');
    await capture(crew, 'formulir-void', info);
    await crew.getByRole('button', { name: 'Tema gelap', exact: true }).click();
    await expect(crew.getByLabel('Nomor transaksi Void')).toHaveValue('SM90001');
    await capture(crew, 'formulir-void', info, 'dark');
    await crew.getByRole('button', { name: 'Lanjutkan', exact: true }).click();
    await expect(crew.getByRole('heading', { name: 'Detail dan kirim' })).toBeFocused();
    await crew.getByLabel('Detail masalah', { exact: true }).fill('CONTOH pesanan Takeaway dibatalkan');
    await crew.getByRole('button', { name: 'Kirim tiket', exact: true }).click();
    await expect(crew.getByRole('heading', { name: 'Void Transaksi · SM90001' })).toBeVisible();
    await expect(crew.getByTestId('ticket-state')).toHaveText('P2 · Menunggu');
    await expect(crew.locator('.ticket-state-caption')).toHaveText('Menunggu Approval');
    await expect(crew.getByText(/Nama Outlet: CONTOH Outlet A/)).toBeVisible();
    await expect(crew.locator('pre')).not.toContainText('Nomor pengganti');
    await expect(crew.getByRole('img', { name: 'Bukti tiket' })).toBeVisible();

    const sa = await saContext.newPage();
    await login(sa, 'sa-a');
    await sa.getByRole('button', { name: 'Approval', exact: true }).click();
    await expect(sa.getByRole('button', { name: /Void Transaksi · SM90001.*Pelapor: CONTOH Crew A/ })).toBeVisible();
    await capture(sa, 'approval', info);
    await sa.getByRole('button', { name: 'Tema gelap', exact: true }).click();
    await capture(sa, 'approval', info, 'dark');
    await sa.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await sa.getByRole('button', { name: 'Setujui', exact: true }).click();
    await sa.getByRole('dialog').getByRole('button', { name: 'Setujui', exact: true }).click();
    await expect(sa.getByText('P2 · Baru', { exact: true })).toBeVisible();

    const supervisor = await itContext.newPage();
    const lazyAssets: string[] = [];
    supervisor.on('request', request => {
      if (/\/(home-reveal|desktop-scroll)-/.test(request.url())) lazyAssets.push(request.url());
    });
    await login(supervisor, 'it-supervisor');
    await expect(supervisor.locator('html')).toHaveClass(/\blenis\b/);
    await expect.poll(() => lazyAssets.length).toBe(2);
    await expect(supervisor.getByRole('columnheader', { name: 'Pelapor' })).toBeVisible();
    await expect(supervisor.getByRole('row', { name: /Void Transaksi · SM90001/ })
      .getByRole('cell', { name: 'CONTOH Crew A', exact: true })).toBeVisible();
    const wheel = (element: Element) => element.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 40 }));
    expect(await supervisor.locator('main').evaluate(wheel)).toBe(false);
    expect(await supervisor.locator('.table-wrap').evaluate(wheel)).toBe(true);
    await capture(supervisor, 'antrean-it', info);
    await supervisor.getByRole('button', { name: 'Tema gelap', exact: true }).click();
    await capture(supervisor, 'antrean-it', info, 'dark');
    await supervisor.getByRole('row', { name: /Void Transaksi · SM90001/ }).click({ button: 'right' });
    await expect(supervisor.getByRole('menuitem', { name: 'Buka detail' })).toBeVisible();
    await supervisor.keyboard.press('Escape');
    await supervisor.keyboard.press('Control+k');
    const palette = supervisor.getByRole('dialog', { name: 'Pintasan IT' });
    await expect(palette.getByRole('combobox', { name: 'Cari tiket' })).toBeFocused();
    expect(await palette.evaluate(wheel)).toBe(true);
    await palette.getByRole('combobox', { name: 'Cari tiket' }).fill('SM90001');
    await expect(supervisor.getByRole('option', { name: /REQ-|INC-/ })).toBeVisible();
    await supervisor.keyboard.press('Escape');
    if (await palette.isVisible()) await supervisor.keyboard.press('Escape');
    await expect(palette).toHaveCount(0);
    await supervisor.emulateMedia({ reducedMotion: 'reduce' });
    await expect(supervisor.locator('html')).not.toHaveClass(/\blenis\b/);
    await expect(supervisor.locator('[data-motion-screen]')).toHaveCSS('transform', 'none');
    expect(await supervisor.getByRole('button', { name: 'Kanban', exact: true }).evaluate(button => getComputedStyle(button).transitionDuration)).toBe('0s');
    await supervisor.getByRole('button', { name: 'Kanban', exact: true }).click();
    await expect(supervisor.getByRole('region', { name: 'Kanban status tiket' }).getByRole('heading'))
      .toHaveText(['Baru', 'Diproses', 'Menunggu', 'Selesai', 'Ditutup', 'Ditolak / Batal']);
    await expect(supervisor.getByRole('button', { name: /Void Transaksi · SM90001.*Pelapor: CONTOH Crew A/ })).toBeVisible();
    await capture(supervisor, 'kanban', info, 'dark');
    await supervisor.getByRole('button', { name: 'Tabel', exact: true }).click();
    await supervisor.getByRole('button', { name: /Void Transaksi · SM90001/ }).click();
    await supervisor.getByRole('button', { name: 'Tugaskan', exact: true }).click();
    const agentPicker = supervisor.getByRole('combobox', { name: 'Agent IT', exact: true });
    await expect(agentPicker).toHaveValue('CONTOH agent');
    await agentPicker.press('ArrowDown');
    await supervisor.getByRole('option', { name: 'CONTOH agent', exact: true }).click();
    await supervisor.getByRole('dialog').getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await expect(supervisor.getByTestId('ticket-state')).toHaveText('P2 · Diproses');
    await expect(supervisor.locator('.ticket-state-caption')).toHaveText('Ditugaskan');
    await supervisor.getByRole('navigation').getByRole('button', { name: 'Tiket', exact: true }).click();
    await supervisor.locator('.section-title').getByRole('button', { name: /status/i }).click();
    await expect(supervisor.getByRole('listbox').getByRole('option'))
      .toHaveText(['Semua status', 'Baru', 'Diproses', 'Menunggu', 'Selesai', 'Ditutup', 'Ditolak / Batal']);
    const groupResponse = supervisor.waitForResponse(response =>
      new URL(response.url()).searchParams.get('statuses') === 'assigned,processing,reopened');
    await supervisor.getByRole('option', { name: 'Diproses', exact: true }).click();
    expect((await groupResponse).ok()).toBe(true);
    await expect(supervisor.getByRole('row', { name: /Void Transaksi · SM90001.*Diproses.*Ditugaskan/ })).toBeVisible();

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
    await expect(crew.getByRole('dialog')).toBeVisible();
    await capture(crew, 'konfirmasi-so', info, 'dark');
    await crew.getByRole('button', { name: /Identitas SO/ }).click();
    await crew.getByRole('option', { name: 'CONTOH SO', exact: true }).click();
    await crew.getByLabel('PIN SO', { exact: true }).fill(fixture.credentials.soPin);
    await crew.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await crew.getByLabel('PIN SO baru', { exact: true }).fill(fixture.credentials.crewPin);
    await crew.getByRole('dialog').getByRole('button', { name: 'Konfirmasi selesai', exact: true }).click();
    await expect(crew.getByText('P2 · Ditutup', { exact: true })).toBeVisible();

    await capture(crew, 'tiket', info, 'dark');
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
    const agentPicker = supervisor!.getByRole('combobox', { name: 'Agent IT', exact: true });
    await expect(agentPicker).toHaveValue('CONTOH agent');
    await agentPicker.press('ArrowDown');
    await supervisor!.getByRole('option', { name: 'CONTOH agent', exact: true }).click();
    await supervisor!.getByRole('dialog').getByRole('button', { name: 'Tugaskan', exact: true }).click();
    await expect(supervisor!.getByTestId('ticket-state')).toHaveText('P3 · Diproses');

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
