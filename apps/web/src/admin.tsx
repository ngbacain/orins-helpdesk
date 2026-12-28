import { copy } from './i18n/id.js';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from 'react-aria-components';
import { api, errorMessage } from './api.js';

type RecordData = Record<string, unknown>;
type Option = { value: string; label: string };
type Field = { key: string; label: string; type?: 'email' | 'password' | 'number' | 'checkbox' | 'datetime-local' | 'select' | 'multi';
  choices?: Option[] | string; optional?: boolean; forRoles?: string[]; defaultValue?: string | number | boolean; source?: string };
type Extra = { key: string; label: string; required: boolean };

const options = (entries: Record<string, string>): Option[] => Object.entries(entries).map(([value, label]) => ({ value, label }));
const id: Field = { key: 'id', label: copy.kode };
const name: Field = { key: 'name', label: copy.nama };
const active: Field = { key: 'enabled', label: copy.aktif, type: 'checkbox', defaultValue: true };
const pick = (key: string, label: string, choice: Field['choices'], optional = false): Field =>
  ({ key, label, type: 'select', choices: choice, optional });
const numeric = (key: string, label: string, defaultValue: number): Field => ({ key, label, type: 'number', defaultValue });
const labelExample: Field = { key: 'label', label: 'Label', defaultValue: 'CONTOH' };
const team = pick('teamId', copy.timIt, 'teams');
const area = pick('areaId', copy.area, 'areas');
const outlet = pick('outletId', copy.outlet, 'outlets');
const roles = options({ office: copy.karyawanOffice, outlet: copy.akunOutlet, sa: copy.supervisorArea,
  agent: copy.agentIt, it_supervisor: copy.supervisorIt, management: 'Manajemen', admin: copy.superAdmin });

const resources: Record<string, { label: string; fields: Field[] }> = {
  areas: { label: copy.area, fields: [id, name] },
  outlets: { label: copy.outlet, fields: [id, name, area] },
  departments: { label: copy.departemen, fields: [id, name] },
  teams: { label: copy.timIt, fields: [id, name] },
  accounts: { label: copy.akun, fields: [id, { key: 'displayName', label: copy.nama }, { key: 'email', label: copy.email, type: 'email' },
    pick('role', copy.role, roles), { ...outlet, forRoles: ['outlet'] },
    { ...pick('departmentId', copy.departemen, 'departments'), forRoles: ['office'] },
    { key: 'areas', label: copy.area, type: 'multi', choices: 'areas', forRoles: ['sa'], optional: true },
    { key: 'teams', label: copy.timIt, type: 'multi', choices: 'teams', forRoles: ['agent', 'it_supervisor'], optional: true },
    { key: 'password', label: copy.kataSandi, type: 'password', optional: true }, active] },
  'outlet-identities': { label: copy.identitasOutlet, fields: [id, { key: 'displayName', label: copy.nama },
    { key: 'pin', label: copy.pin, type: 'password', optional: true }, active] },
  'outlet-roles': { label: copy.penugasanOutlet, fields: [pick('identityId', copy.identitasOutlet, 'outlet-identities'), outlet,
    pick('role', copy.role, options({ crew: copy.crew, so: copy.supervisorOutlet })),
    { key: 'validFrom', label: copy.berlakuMulai, type: 'datetime-local', optional: true },
    { key: 'validUntil', label: copy.berlakuSampai, type: 'datetime-local', optional: true }] },
  categories: { label: copy.kategori, fields: [id, name, team,
    pick('kind', copy.jenisTiket, options({ incident: 'Insiden', request: 'Permintaan', void: 'Void', menu_open: copy.bukaMenu, menu_close: copy.tutupMenu })),
    pick('audience', 'Cakupan', options({ all: 'Semua', office: copy.office, outlet: copy.outlet }), true),
    { ...pick('priority', copy.prioritas, options({ 1: 'P1', 2: 'P2', 3: 'P3', 4: 'P4' })), source: 'default_priority' },
    { key: 'photoRequired', label: copy.fotoWajib, type: 'checkbox' }, active] },
  'category-area-routes': { label: copy.routingKategoriPerArea, fields: [pick('categoryId', copy.kategori, 'categories'), area, team] },
  'approval-routes': { label: copy.ruteApproval, fields: [area, pick('primaryId', copy.saUtama, 'supervisors'),
    pick('substituteId', copy.saPengganti, 'supervisors', true), pick('escalationId', copy.penerimaEskalasi, 'accounts', true),
    { key: 'substituteFrom', label: copy.penggantiMulai, type: 'datetime-local', optional: true },
    { key: 'substituteUntil', label: copy.penggantiSampai, type: 'datetime-local', optional: true },
    { key: 'primaryUnavailable', label: copy.saUtamaTidakTersedia, type: 'checkbox' }] },
  'approval-policy': { label: copy.jadwalApproval, fields: [labelExample, numeric('reminder', copy.pengingatMenit, 30),
    numeric('escalation', copy.eskalasiMenit, 60), numeric('substitute', copy.penggantiMenit, 120),
    numeric('repeat', copy.ulangiMenit, 120), { key: 'email', label: copy.notifikasiEmail, type: 'checkbox', defaultValue: true }] },
  'workflow-policy': { label: copy.kebijakanAlur, fields: [labelExample, numeric('closeDays', copy.tutupOtomatisHari, 3),
    numeric('reopenDays', copy.bukaUlangHari, 7), numeric('evidenceRetentionDays', copy.retensiBuktiHari, 180)] },
};

const lookups = ['areas', 'outlets', 'departments', 'teams', 'accounts', 'outlet-identities', 'categories'];
const snake = (name: string) => name.replace(/[A-Z]/g, value => '_' + value.toLowerCase());

function rowValues(row: RecordData | undefined, fields: Field[]) {
  const item = (row?.value ?? row ?? {}) as RecordData;
  return Object.fromEntries(fields.map(field => {
    const value = item[field.key] ?? item[field.source ?? snake(field.key)] ?? field.defaultValue;
    const localDate = field.type === 'datetime-local' && typeof value === 'string'
      ? new Date(new Date(value).valueOf() - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : undefined;
    return [field.key, localDate ?? value ?? (field.type === 'checkbox' ? false : field.type === 'multi' ? [] : '')];
  }));
}

export function Admin() {
  const [resource, setResource] = useState('areas');
  const schema = resources[resource]!;
  const [rows, setRows] = useState<RecordData[]>([]);
  const [choices, setChoices] = useState<Record<string, Option[]>>({});
  const [input, setInput] = useState<RecordData>(() => rowValues(undefined, schema.fields));
  const [extras, setExtras] = useState<Extra[]>([]);
  const [selected, setSelected] = useState('');
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void Promise.all([...lookups, resource].map(key => api<RecordData[]>('/admin/' + key))).then(result => {
      if (!active) return;
      const loaded = Object.fromEntries(lookups.map((key, index) => [key, result[index] ?? []]));
      const converted = Object.fromEntries(Object.entries(loaded).map(([key, records]) =>
        [key, records.map(item => ({ value: String(item.id), label: String(item.name ?? item.display_name) }))]));
      converted.supervisors = (loaded.accounts ?? []).filter(item => item.role === 'sa' && item.enabled)
        .map(item => ({ value: String(item.id), label: String(item.display_name) }));
      setChoices(converted);
      const stored = result.at(-1) ?? [];
      setRows(stored);
      if (resource.endsWith('-policy') && stored.length) setInput(rowValues(stored[0], schema.fields));
    }).catch(reason => { if (active) setError(errorMessage(reason)); });
    return () => { active = false; };
  }, [resource, schema.fields]);

  function select(item: string) {
    setSelected(item); setSaved(false); setError('');
    const row = item === '' ? undefined : rows[Number(item)];
    setInput(rowValues(row, schema.fields));
    setExtras(Array.isArray(row?.form_fields) ? row.form_fields as Extra[] : []);
  }

  const fields = schema.fields.filter(field => !field.forRoles || field.forRoles.includes(String(input.role)));
  const set = (key: string, value: unknown) => setInput(previous => ({ ...previous, [key]: value }));
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaved(false); setError(''); setBusy(true);
    const data = Object.fromEntries(fields.flatMap(field => {
      const value = input[field.key];
      if (field.optional && value === '' && field.type === 'password') return [];
      if (field.optional && value === '') return field.key === 'audience' ? [] : [[field.key, null]];
      if (field.type === 'datetime-local') return [[field.key, new Date(String(value)).toISOString()]];
      return [[field.key, field.type === 'number' || field.key === 'priority' ? Number(value) : value]];
    }));
    if (resource === 'categories') data.formFields = extras;
    try {
      await api('/admin/' + resource, 'PUT', data);
      setRows(await api<RecordData[]>('/admin/' + resource));
      setInput(previous => ({ ...previous, password: '', pin: '' }));
      setSaved(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <section className="panel form-panel"><h1>{copy.konfigurasiAdmin}</h1>
    <label>{copy.jenisKonfigurasi}<select value={resource} onChange={event => {
      const type = event.target.value;
      setResource(type); setRows([]); setSelected(''); setSaved(false); setError(''); setExtras([]);
      setInput(rowValues(undefined, resources[type]!.fields));
    }}>{Object.entries(resources).map(([key, config]) => <option key={key} value={key}>{config.label}</option>)}</select></label>
    {!resource.endsWith('-policy') && <label>{copy.dataTersimpan}<select value={selected} onChange={event => select(event.target.value)}>
      <option value="">{copy.tambahData}</option>
      {rows.map((row, index) => <option value={index} key={index}>{String(row.name ?? row.display_name ?? row.id ??
        [row.area_id, row.outlet_id, row.identity_id, row.category_id].filter(Boolean).join(' · '))}</option>)}
    </select></label>}
    <form onSubmit={save}><fieldset disabled={busy}>
      {fields.map(field => {
        const opts = typeof field.choices === 'string' ? (choices[field.choices] ?? []) : (field.choices ?? []);
        const value = input[field.key];
        if (field.type === 'checkbox') return <label className="check" key={field.key}><input type="checkbox" checked={Boolean(value)}
          onChange={event => set(field.key, event.target.checked)} />{field.label}</label>;
        if (field.type === 'select' || field.type === 'multi') return <label key={field.key}>{field.label}
          <select multiple={field.type === 'multi'} value={field.type === 'multi' ? value as string[] : String(value ?? '')}
            required={!field.optional} onChange={event => set(field.key, field.type === 'multi'
              ? Array.from(event.target.selectedOptions, option => option.value) : event.target.value)}>
            {field.type === 'select' && <option value="">{field.optional ? copy.tidakDipilih : 'Pilih'}</option>}
            {opts.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select></label>;
        return <label key={field.key}>{field.label}<input type={field.type ?? 'text'} value={String(value ?? '')} required={!field.optional}
          autoComplete={field.type === 'password' ? 'new-password' : undefined} onChange={event => set(field.key, event.target.value)} /></label>;
      })}
      {resource === 'categories' && <fieldset><legend>{copy.fieldTambahan}</legend>
        {extras.map((item, index) => <fieldset key={index}><legend>{copy.field} {index + 1}</legend>
          <label>{copy.kodeField}<input value={item.key} required pattern="[a-z][a-z0-9_]{0,39}"
            onChange={event => setExtras(previous => previous.map((row, position) => position === index ? { ...row, key: event.target.value } : row))} /></label>
          <label>{copy.labelField}<input value={item.label} required
            onChange={event => setExtras(previous => previous.map((row, position) => position === index ? { ...row, label: event.target.value } : row))} /></label>
          <label className="check"><input type="checkbox" checked={item.required}
            onChange={event => setExtras(previous => previous.map((row, position) => position === index ? { ...row, required: event.target.checked } : row))} />{copy.wajibDiisi}</label>
          <Button className="button" onPress={() => setExtras(previous => previous.filter((_, position) => position !== index))}>{copy.hapusField}</Button>
        </fieldset>)}
        <Button className="button" isDisabled={extras.length >= 12} onPress={() => setExtras(previous => [...previous, { key: '', label: '', required: false }])}>{copy.tambahField}</Button>
      </fieldset>}
      {error && <p className="error" role="alert">{error}</p>}{saved && <p role="status">{copy.konfigurasiTersimpan}</p>}
      <Button className="button primary" type="submit" isDisabled={busy}>{copy.simpanKonfigurasi}</Button>
    </fieldset></form>
  </section>;
}
