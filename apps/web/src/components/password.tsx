'use client';
import { MIN_PASSWORD } from '@workmesh/contracts';
import { useState } from 'react';
import { useChange } from '@/lib/api';
import { ErrorNote, Field } from './ui';

export function PasswordForm({ first, onDone }: { first?: boolean; onDone?: () => void }) {
  const change = useChange();
  const [differs, setDiffers] = useState(false);
  return (
    <form className="stack" onSubmit={(e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const isDifferent = form.get('next') !== form.get('again');
      setDiffers(isDifferent);
      if (!isDifferent) change.mutate({ path: 'me/password', method: 'PUT', body: { current: form.get('current'), next: form.get('next') } }, { onSuccess: onDone });
    }}>
      <Field label={first ? 'The password you were given' : 'Current password'}>{(id) => <input id={id} name="current" type="password" required autoComplete="current-password" />}</Field>
      <Field label="New password" hint={`At least ${MIN_PASSWORD} characters. Three or four random words work well.`}>{(id) => <input id={id} name="next" type="password" required minLength={MIN_PASSWORD} maxLength={200} autoComplete="new-password" />}</Field>
      <Field label="New password again">{(id) => <input id={id} name="again" type="password" required autoComplete="new-password" />}</Field>
      <ErrorNote error={differs ? new Error('The two new passwords are different.') : change.error} />
      <button className="primary" disabled={change.isPending}>Save password</button>
    </form>
  );
}
