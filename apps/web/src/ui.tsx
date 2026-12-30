import { useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Select, SelectValue } from 'react-aria-components';
import { api, type Ticket } from './api.js';
import { copy } from './i18n/index.js';
import { ButtonMotion as Button, SheetMotion } from './animation.js';

export const icon = { size: 20, strokeWidth: 1.75, 'aria-hidden': true } as const;
export type Choice = { id: string; name: string };

export function ErrorLine({ message }: { message: string }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

export function useMobile() {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 599px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(max-width: 599px)');
    const update = () => setMobile(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return mobile;
}

export function ChoiceSelect({ label, name, items, value, onChange, required }: {
  label: string; name?: string; items: Choice[]; value: string; onChange: (value: string) => void; required?: boolean;
}) {
  return <Select className="choice-field" name={name} selectedKey={value || null} onSelectionChange={key => onChange(String(key ?? ''))}
    isRequired={required} placeholder={copy.pilihOpsi}>
    <Label>{label}</Label>
    <Button className="choice-trigger"><SelectValue /><ChevronDown {...icon} /></Button>
    <Popover className="choice-popover" aria-label={label}>
      <SheetMotion><ListBox items={items} className="choice-list">{item => <ListBoxItem id={item.id} textValue={item.name}>
        {({ isSelected }) => <>{item.name}{isSelected && <Check {...icon} />}</>}
      </ListBoxItem>}</ListBox></SheetMotion>
    </Popover>
  </Select>;
}

export function ResponsiveSelect(props: Parameters<typeof ChoiceSelect>[0]) {
  const mobile = useMobile();
  if (mobile) return <ChoiceSelect {...props} />;
  return <label>{props.label}<select name={props.name} value={props.value} required={props.required}
    onChange={event => props.onChange(event.target.value)}>
    {props.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
  </select></label>;
}

export function SearchPicker({ label, name, items, value, onChange, required }: {
  label: string; name?: string; items: Choice[]; value: string; onChange: (value: string) => void; required?: boolean;
}) {
  return <ComboBox className="choice-field" name={name} isRequired={required} defaultItems={items} menuTrigger="focus"
    selectedKey={value || null} onSelectionChange={key => onChange(String(key ?? ''))}>
    <Label>{label}</Label>
    <div className="choice-input"><Input placeholder={copy.cariPilihan} /><Button className="choice-toggle" aria-label={copy.bukaPilihan}><ChevronDown {...icon} /></Button></div>
    <Popover className="choice-popover" aria-label={label}>
      <SheetMotion><ListBox<Choice> className="choice-list" renderEmptyState={() => copy.tidakAdaHasil}>
        {item => <ListBoxItem id={item.id} textValue={item.name}>{item.name}</ListBoxItem>}
      </ListBox></SheetMotion>
    </Popover>
  </ComboBox>;
}

export function ChipPicker({ label, items, value, onChange }: {
  label: string; items: Choice[]; value: string[]; onChange: (value: string[]) => void;
}) {
  return <div className="chip-picker">
    <SearchPicker label={label} items={items.filter(item => !value.includes(item.id))} value=""
      onChange={id => { if (id) onChange([...value, id]); }} />
    <ul className="selected-chips" aria-label={label}>
      {value.map(id => <li key={id}><Button className="filter-chip" aria-label={`${copy.hapusPilihan} ${items.find(item => item.id === id)?.name ?? id}`}
        onPress={() => onChange(value.filter(item => item !== id))}>
        {items.find(item => item.id === id)?.name ?? id}<X {...icon} />
      </Button></li>)}
    </ul>
  </div>;
}

export function Segmented<T extends string>({ label, value, choices, onChange }: {
  label: string; value: T; choices: readonly { value: T; label: string; glyph?: ReactNode }[]; onChange: (value: T) => void;
}) {
  return <div className="segmented" role="group" aria-label={label}>
    {choices.map(item => <Button key={item.value} aria-pressed={item.value === value} onPress={() => onChange(item.value)}>
      {item.glyph}{item.label}
    </Button>)}
  </div>;
}

export function TicketSearch({ value, setValue, select, autoFocus }: {
  value: string; setValue: (value: string) => void; select: (id: string) => void; autoFocus?: boolean;
}) {
  const [items, setItems] = useState<Ticket[]>([]);
  useEffect(() => {
    const query = value.trim();
    if (query.length < 2) return;
    let live = true;
    const timer = window.setTimeout(() => {
      void api<{ items: Ticket[] }>(`/tickets?q=${encodeURIComponent(query)}&limit=6`).then(result => {
        if (live) setItems(result.items);
      }).catch(() => { if (live) setItems([]); });
    }, 180);
    return () => { live = false; window.clearTimeout(timer); };
  }, [value]);
  return <ComboBox className="choice-field ticket-search" allowsCustomValue allowsEmptyCollection inputValue={value} items={value.trim().length >= 2 ? items : []}
    onInputChange={value => { setValue(value); setItems([]); }} onSelectionChange={key => { if (key) select(String(key)); }}>
    <Label>{copy.cariTiket}</Label>
    <div className="choice-input search-input"><Search {...icon} /><Input autoFocus={autoFocus} maxLength={100} placeholder={copy.nomorTiketNomorSmAtauOutlet} /></div>
    <Popover className="choice-popover" aria-label={copy.cariTiket}>
      <SheetMotion><ListBox<Ticket> className="choice-list" renderEmptyState={() => copy.tidakAdaHasil}>{item =>
        <ListBoxItem id={item.id} textValue={item.number}><span><strong>{item.number}</strong>{' · '}{item.title}
          <small>{item.outlet_name ?? item.department_name}</small></span></ListBoxItem>}
      </ListBox></SheetMotion>
    </Popover>
  </ComboBox>;
}
