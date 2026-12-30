import { copy } from './i18n/index.js';
import { useState, type FormEvent } from 'react';
import { ButtonMotion as Button } from './animation.js';
import { api, errorMessage, type Viewer } from './api.js';

export function Credentials({ viewer, onPasswordChanged, onPinChanged }: {
  viewer: Viewer; onPasswordChanged: () => void; onPinChanged: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  async function change(event: FormEvent<HTMLFormElement>, kind: 'pin' | 'password') {
    event.preventDefault(); setError(''); setSaved(false); setBusy(true);
    const form = event.currentTarget;
    const input = new FormData(form);
    try {
      if (kind === 'pin') {
        await api('/auth/outlet/pin', 'POST', { currentPin: input.get('current'), newPin: input.get('new') });
        await onPinChanged();
      } else {
        await api('/auth/password', 'POST', { currentPassword: input.get('current'), newPassword: input.get('new') });
        onPasswordChanged();
      }
      form.reset(); setSaved(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  const pin = viewer.role === 'outlet' && Boolean(viewer.crew_id);
  const password = !viewer.pin_change_required && (viewer.role !== 'outlet' || viewer.identity_role === 'so');
  return <section className="panel form-panel">
    <h1>{viewer.pin_change_required ? copy.gantiPinAwalSupervisorOutlet : copy.kredensial}</h1>
    {error && <p className="error" role="alert">{error}</p>}
    {saved && <p role="status">{copy.kredensialDiperbarui}</p>}
    {pin && <form onSubmit={event => void change(event, 'pin')}>
      <label>{copy.pinSaatIni}<input type="password" name="current" inputMode="numeric" pattern="[0-9]{6,12}" required /></label>
      <label>{copy.pinBaru}<input type="password" name="new" inputMode="numeric" pattern="[0-9]{6,12}" required /></label>
      <Button type="submit" className="button primary" isDisabled={busy}>{copy.simpanPin}</Button>
    </form>}
    {password && <form onSubmit={event => void change(event, 'password')}>
      <label>{copy.kataSandiSaatIni}<input type="password" name="current" required autoComplete="current-password" /></label>
      <label>{copy.kataSandiBaru}<input type="password" name="new" required minLength={12} autoComplete="new-password" /></label>
      <Button type="submit" className="button primary" isDisabled={busy}>{copy.simpanKataSandi}</Button>
    </form>}
  </section>;
}
