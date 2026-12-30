import { channelLabels, copy, exceptionLabels, menuScopeLabels, voidKindLabels } from './i18n/index.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Calendar, CalendarCell, CalendarGrid, DateInput, DatePicker, DateSegment, Dialog, Group,
  Heading, Label, Popover, Radio, RadioGroup, TimeField } from 'react-aria-components';
import { ArrowLeft, ArrowRight, CalendarDays, Camera, CircleAlert, CircleOff, ClipboardPlus, ListMinus, ListPlus, Pencil } from 'lucide-react';
import { parseDateTime, toCalendarDate, toTime, today } from '@internationalized/date';
import type { Slot } from '../../../packages/ticket-values.js';
import { api, errorMessage, type Category, type Evidence, type TicketDetail, type Viewer } from './api.js';
import { compress } from './evidence.js';
import { ChoiceSelect, SearchPicker, icon, useMobile } from './ui.js';
import { ButtonMotion as Button, StageMotion } from './animation.js';

const formatJakarta = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const fileLabels: Record<Slot, string> = { void: copy.buktiTransaksiVoid, replacement: copy.buktiTransaksiPengganti, photo: copy.fotoPendukung };
const categoryIcons = { incident: CircleAlert, request: ClipboardPlus, void: CircleOff, menu_open: ListPlus, menu_close: ListMinus };
const voidHelp = { replace: copy.voidGantiPetunjuk, cancel: copy.voidBatalPetunjuk, stored_menu: copy.voidSimpanPetunjuk };
const steps = [copy.langkahKategori, copy.langkahKonteks, copy.langkahDetail];

function defaultTime(previous: unknown) {
  return formatJakarta.format(previous ? new Date(String(previous)) : new Date()).replace(' ', 'T');
}

function PhotoUpload({ slot, required, existing }: { slot: Slot; required: boolean; existing: Evidence[] }) {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState('');
  const label = fileLabels[slot];
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return <div className="photo-upload">
    <label>
      <span>{label}</span>
      <span className="button photo-upload-button">
        <Camera {...icon} /><span aria-hidden="true">{file ? copy.gantiFoto : copy.unggahFoto}</span>
        <input name={slot} aria-label={label} type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
          required={required && !existing.length} onChange={event => setFile(event.currentTarget.files?.[0])} />
      </span>
    </label>
    {preview && <img className="photo-preview" src={preview} alt={`${copy.pratinjau} ${label}`} />}
    {file ? <span className="hint">{file.name}</span>
      : existing.map(evidence => <span className="hint" key={evidence.id}>{evidence.filename} {copy.tersedia}</span>)}
  </div>;
}

export function TicketForm({ viewer, edit, onDone }: {
  viewer: Viewer; edit?: TicketDetail; onDone: (id: string, warning: boolean) => void;
}) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const [chosenOutlet, setChosenOutlet] = useState<string | null>(null);
  const [categoryId, setCategory] = useState(edit?.category_id ?? '');
  const [channel, setChannel] = useState(String(edit?.form.channel ?? 'takeaway'));
  const [voidKind, setVoidKind] = useState(String(edit?.form.voidKind ?? 'cancel'));
  const [exception, setException] = useState(String(edit?.form.exception ?? ''));
  const [menuScope, setMenuScope] = useState(String(edit?.form.menuScope ?? 'all'));
  const [step, setStep] = useState(edit ? 1 : 0);
  const mobile = useMobile();
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [date, setDate] = useState(() => toCalendarDate(parseDateTime(defaultTime(edit?.form.happenedAt))));
  const [time, setTime] = useState(() => toTime(parseDateTime(defaultTime(edit?.form.happenedAt))));
  const [pending, setPending] = useState(false);
  const [initial, setInitial] = useState(true);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState(false);
  const operation = useRef<{ key: string; body: unknown } | null>(null);
  const saving = useRef(false);
  useEffect(() => {
    void Promise.all([api<Category[]>('/categories'), ['sa', 'outlet'].includes(viewer.role) ? api<{ id: string; name: string }[]>('/outlets') : []])
      .then(([options, scope]) => {
        setCategories(options); setOutlets(scope);
        if (!edit) setCategory(options[0]?.id ?? '');
      }).catch(error => setError(errorMessage(error))).finally(() => setInitial(false));
  }, [viewer.role, edit]);
  const category = categories.find(item => item.id === categoryId);
  const isVoid = category?.kind === 'void';
  const isMenu = category?.kind === 'menu_open' || category?.kind === 'menu_close';
  const isPos = isVoid || isMenu;
  const special = channel === 'gofood' || channel === 'grabfood';
  const replace = isVoid && voidKind === 'replace';
  const categoryTiles = !edit && (mobile || viewer.role === 'outlet' || viewer.role === 'sa');
  const quickIncident = !edit && viewer.role === 'outlet' && category?.kind === 'incident' && !category.form_fields.length;
  const slots: Slot[] = isVoid ? (replace ? ['void', 'replacement'] : ['void']) : ['photo'];
  const existing = (slot: Slot): Evidence[] => edit?.attachments.filter(file => file.slot === slot && !file.purged_at && !file.supplemental) ?? [];

  function goToStep(next: number) {
    setStep(next);
    requestAnimationFrame(() => { stepHeading.current?.focus(); window.scrollTo(0, 0); });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mobile && step !== 2) return;
    if (saving.current) return;
    saving.current = true;
    setPending(true); setError(''); setWarning(false);
    const values = new FormData(event.currentTarget);
    const text = (name: string) => String(values.get(name) ?? '').trim();
    try {
      if (!operation.current) {
        const outletId = viewer.role === 'sa' && !edit ? (chosenOutlet ?? outlets[0]?.id) || undefined : undefined;
        const files = slots.flatMap(slot => {
          const file = values.get(slot);
          return file instanceof File && file.size ? [{ slot, file }] : [];
        });
        const remaining = slots.flatMap(slot => files.some(item => item.slot === slot) ? [] : existing(slot).map(file => file.id));
        const draft = files.length || remaining.length
          ? await api<{ id: string }>('/ticket-drafts', 'POST', { outletId, ticketId: edit?.id }) : undefined;
        const attachmentIds = [...remaining];
        if (draft) {
          for (const item of files) {
            const form = new FormData();
            form.append('file', await compress(item.file));
            const uploaded = await api<Evidence>(`/ticket-drafts/${draft.id}/attachments?slot=${item.slot}`, 'POST', form);
            attachmentIds.push(uploaded.id);
          }
        }
        const pos = isPos ? {
          pic: text('pic'), happenedAt: new Date(date.toString() + 'T' + time.toString() + '+07:00').toISOString(),
          ...(isVoid ? { channel, voidKind, voidNo: text('voidNo'),
            replacementNo: replace ? text('replacementNo') : undefined, exception: special ? exception : undefined,
            exceptionDetail: special && exception === 'other' ? text('exceptionDetail') : undefined }
            : { menuScope }),
        } : undefined;
        const fields = Object.fromEntries((category?.form_fields ?? []).map(field => [field.key, text('field_' + field.key)]));
        const description = text('description');
        const title = category?.kind === 'void' ? `${category.name} · ${text('voidNo').toUpperCase()}`
          : isMenu && category ? category.name : quickIncident ? description : text('title');
        operation.current = { key: crypto.randomUUID(), body: {
          title: title.slice(0, 160), description, pos, fields, draftId: draft?.id, attachmentIds,
          ...(edit ? { version: edit.version } : { categoryId, outletId, contact: text('contact') || undefined }),
        } };
      }
      const path = edit ? `/tickets/${edit.id}/pos/resubmissions` : '/tickets';
      const result = await api<{ id: string; duplicateWarning: boolean }>(path, 'POST', operation.current.body, { 'Idempotency-Key': operation.current.key });
      onDone(result.id, result.duplicateWarning);
    } catch (error) { setError(errorMessage(error)); }
    finally { saving.current = false; setPending(false); }
  }

  async function checkDuplicate(form: HTMLFormElement | null) {
    if (!form || !isVoid) return;
    const values = new FormData(form);
    const voidNo = String(values.get('voidNo') ?? '').trim();
    const replacementNo = String(values.get('replacementNo') ?? '').trim();
    setWarning(false);
    if (!/^SM\d+$/i.test(voidNo) && !/^SM\d+$/i.test(replacementNo)) return;
    try {
      const check = await api<{ duplicateWarning: boolean }>('/tickets/duplicate-check', 'POST', {
        voidNo: /^SM\d+$/i.test(voidNo) ? voidNo : undefined,
        replacementNo: /^SM\d+$/i.test(replacementNo) ? replacementNo : undefined, ticketId: edit?.id,
      });
      setWarning(check.duplicateWarning);
    } catch { /* Submit tetap menjalankan pemeriksaan server. */ }
  }

  if (initial) return <p role="status">{copy.memuatFormulir}</p>;
  return <section className="panel form-panel workspace-form ticket-entry">
    <h1>{edit ? copy.koreksiPengajuan : copy.buatTiket}</h1>
    {mobile && <>
      <ol className="form-steps" aria-label={copy.kategoriPengajuan}>
        {(edit ? steps.slice(1) : steps).map((label, index) => {
          const current = index + Number(Boolean(edit)) === step;
          return <li key={label} aria-current={current ? 'step' : undefined}><span>{index + 1}</span>{label}</li>;
        })}
      </ol>
      <h2 ref={stepHeading} tabIndex={-1} className="sr-only">{steps[step]}</h2>
    </>}
    <form onSubmit={submit} onChange={() => { operation.current = null; }}>
      <fieldset disabled={pending}>
        <StageMotion hidden={mobile && step !== 0}>
        {categoryTiles && <fieldset><legend>{copy.kategori}</legend><div className="category-grid">
          {categories.map(item => {
            const Symbol = categoryIcons[item.kind];
            return <Button key={item.id} className="button category-tile" aria-pressed={categoryId === item.id}
              onPress={() => { setCategory(item.id); operation.current = null; if (mobile) goToStep(1); }}>
              <span><Symbol {...icon} size={24} /></span>{item.name}
            </Button>;
          })}
        </div></fieldset>}
        {!edit && !categoryTiles && <label>{copy.kategori}<select value={categoryId} onChange={event => setCategory(event.target.value)} required>
          {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>}
        </StageMotion>
        <StageMotion hidden={mobile && step !== 1}>
        {mobile && category && <div className="chosen-category"><span>{category.name}</span>{!edit && <Button className="button quiet" onPress={() => goToStep(0)}><Pencil {...icon} />{copy.ubahKategori}</Button>}</div>}
        <div className="form-columns">
        {!edit && viewer.role === 'sa' && <SearchPicker label={copy.outlet} items={outlets} value={chosenOutlet ?? outlets[0]?.id ?? ''}
          onChange={value => { setChosenOutlet(value); operation.current = null; }} required />}
        {(edit?.outlet_name || viewer.role === 'outlet') && <label>{copy.namaOutlet}<input value={edit?.outlet_name ?? outlets.find(outlet => outlet.id === viewer.outlet_id)?.name ?? ''} readOnly />
        </label>}
        {viewer.role === 'office' && <label>{copy.departemen}<input value={viewer.department_name ?? ''} readOnly />
        </label>}
        <label>{copy.pelapor}<input value={edit?.reporter_name ?? viewer.crew_name ?? viewer.display_name} readOnly /></label>
        {isPos && <>
          <label>{copy.namaPic}<input name="pic" required maxLength={100} defaultValue={String(edit?.form.pic ?? viewer.crew_name ?? viewer.display_name)} /></label>
          <div className="date-time">
            <DatePicker value={date} isRequired maxValue={today('Asia/Jakarta')} onChange={value => {
              if (value) { setDate(value); operation.current = null; }
            }}>
              <Label>{copy.tanggalKejadian}</Label>
              <Group className="date-group"><DateInput className="date-input">{segment => <DateSegment segment={segment} />}</DateInput>
                <Button className="button" aria-label={copy.bukaKalender}><CalendarDays {...icon} /></Button>
              </Group>
              <Popover className="calendar-popover"><Dialog>
                <Calendar>
                  <div className="section-title"><Button className="button" slot="previous" aria-label={copy.bulanSebelumnya}>‹</Button>
                    <Heading /><Button className="button" slot="next" aria-label={copy.bulanBerikutnya}>›</Button></div>
                  <CalendarGrid>{cell => <CalendarCell date={cell} />}</CalendarGrid>
                </Calendar>
              </Dialog></Popover>
            </DatePicker>
            <TimeField value={time} hourCycle={24} isRequired onChange={value => {
              if (value) { setTime(value); operation.current = null; }
            }}>
              <Label>{copy.jamKejadianWib}</Label>
              <DateInput className="date-input">{segment => <DateSegment segment={segment} />}</DateInput>
            </TimeField>
          </div>
        </>}
        </div>
        {isMenu && <ChoiceSelect label={copy.jenisTransaksi} name="menuScope" value={menuScope}
          items={Object.entries(menuScopeLabels).map(([id, name]) => ({ id, name }))}
          onChange={value => { setMenuScope(value); operation.current = null; }} />}
        {isVoid && <>
          <RadioGroup className="ticket-radio" data-testid="channel" name="channel" value={channel} onChange={value => { setChannel(value); operation.current = null; }}>
            <Label>{copy.jenisTransaksi}</Label><div className="channel-grid">
              {Object.entries(channelLabels).map(([key, label]) => <Radio className="radio-chip" key={key} value={key}>{label}</Radio>)}
            </div>
          </RadioGroup>
          <RadioGroup className="ticket-radio" data-testid="voidKind" name="voidKind" value={voidKind} onChange={value => { setVoidKind(value); operation.current = null; }}>
            <Label>{copy.jenisVoid}</Label><div className="void-options">
              {Object.entries(voidKindLabels).map(([key, label]) => <Radio className="radio-card" key={key} value={key} aria-label={label}>
                <span className="radio-indicator" aria-hidden="true" /><span><strong>{label}</strong><small>{voidHelp[key as keyof typeof voidHelp]}</small></span>
              </Radio>)}
            </div>
          </RadioGroup>
          <div className="transaction-evidence">
            <div>
              <label>{copy.nomorTransaksiVoid}<input name="voidNo" required pattern="[Ss][Mm][0-9]+"
                defaultValue={String(edit?.form.voidNo ?? '')} onBlur={event => void checkDuplicate(event.target.form)} /></label>
              <PhotoUpload slot="void" required existing={existing('void')} />
            </div>
            {replace && <div>
              <label>{copy.nomorTransaksiPengganti}<input name="replacementNo" required pattern="[Ss][Mm][0-9]+"
                defaultValue={String(edit?.form.replacementNo ?? '')} onBlur={event => void checkDuplicate(event.target.form)} /></label>
              <PhotoUpload slot="replacement" required existing={existing('replacement')} />
            </div>}
          </div>
          {warning && <p className="notice" role="status">{copy.nomorTransaksiJugaDigunakanPadaPengajuanLain}</p>}
          {special && <ChoiceSelect label={copy.kondisiKhusus} required value={exception}
            items={Object.entries(exceptionLabels).map(([id, name]) => ({ id, name }))}
            onChange={value => { setException(value); operation.current = null; }} />}
          {special && exception === 'other' && <label>{copy.keteranganKondisi}<textarea name="exceptionDetail" required maxLength={500} defaultValue={String(edit?.form.exceptionDetail ?? '')} /></label>}
        </>}
        {mobile && step === 1 && <Button className="button primary" onPress={event => {
          const stage = (event.target as HTMLElement).closest('.form-stage');
          const controls = stage?.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea');
          for (const control of controls ?? []) {
            if (control.willValidate && !control.checkValidity()) { control.reportValidity(); return; }
          }
          if (viewer.role === 'sa' && !edit && !(chosenOutlet ?? outlets[0]?.id)) return;
          if (isVoid && special && !exception) return;
          goToStep(2);
        }}>{copy.lanjutkan}<ArrowRight {...icon} /></Button>}
        </StageMotion>
        <StageMotion hidden={mobile && step !== 2}>
        {!isVoid && <PhotoUpload key={categoryId} slot="photo" required={Boolean(category?.photo_required || quickIncident)} existing={existing('photo')} />}
        {!isPos && !quickIncident && <label>{copy.judul}<input name="title" required maxLength={160} defaultValue={edit?.title} /></label>}
        {quickIncident ? <label>{copy.detailMasalah}<input name="description" required maxLength={240} placeholder={copy.tulisMasalahDalamSatuKalimat} /></label>
          : <label>{copy.detailMasalah}<textarea name="description" required maxLength={4000} defaultValue={edit?.description} /></label>}
        {viewer.role === 'office' && !edit && <label>{copy.kontak}<input name="contact" maxLength={150} /></label>}
        {category?.form_fields.map(field => <label key={field.key}>{field.label}
          <input name={'field_' + field.key} maxLength={500} required={field.required}
            defaultValue={(edit?.form.fields as Record<string, string> | undefined)?.[field.key] ?? ''} />
        </label>)}
        </StageMotion>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        {mobile && step === 2 && <Button className="button" isDisabled={pending} onPress={() => goToStep(1)}><ArrowLeft {...icon} />{copy.kembali}</Button>}
        {(!mobile || step === 2) && <Button type="submit" className="button primary" isDisabled={pending || !category || (viewer.role === 'sa' && !edit && !(chosenOutlet ?? outlets[0]?.id))}>
          {pending ? copy.sedangMengirim : edit ? copy.kirimUlang : copy.kirimTiket}
        </Button>}
      </div>
    </form>
  </section>;
}
