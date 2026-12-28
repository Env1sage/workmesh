'use client';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { GateArt } from '@/components/brand';
import { ErrorNote, Field } from '@/components/ui';
import { afterSignIn, api } from '@/lib/api';

export default function SignIn() {
  const [byLink, setByLink] = useState(true);
  const link = useMutation({ mutationFn: (email: string) => api('auth/links', 'POST', { email }) });
  const password = useMutation({ mutationFn: (form: FormData) => api('auth/password-sessions', 'POST', Object.fromEntries(form)), onSuccess: afterSignIn });
  return (
    <main className="gate">
      <GateArt />
      <div className="gate-form">
        {link.isSuccess ? (
          <div className="stack">
            <h1>Check your email</h1>
            <p>If {link.variables} belongs to someone here, a sign-in link is on its way. It works once, for 15 minutes.</p>
            <button onClick={() => link.reset()}>Use another email</button>
          </div>
        ) : (
          <div className="stack">
            <h1>Sign in</h1>
            <div className="tabs" role="group" aria-label="How to sign in">
              <button className="grow" aria-pressed={byLink} onClick={() => setByLink(true)}>Email me a link</button>
              <button className="grow" aria-pressed={!byLink} onClick={() => setByLink(false)}>Company mail</button>
            </div>
            {byLink ? (
              <form key="link" className="stack" onSubmit={(e) => { e.preventDefault(); link.mutate(String(new FormData(e.currentTarget).get('email'))); }}>
                <Field label="Email" hint="Clients sign in this way. There is no password to remember.">{(id) => <input id={id} name="email" type="email" required autoComplete="email" autoFocus />}</Field>
                <ErrorNote error={link.error} />
                <button className="primary" disabled={link.isPending}>Email me a link</button>
              </form>
            ) : (
              <form key="password" className="stack" onSubmit={(e) => { e.preventDefault(); password.mutate(new FormData(e.currentTarget)); }}>
                <Field label="Your company mail address">{(id) => <input id={id} name="address" type="email" required autoComplete="username" autoFocus />}</Field>
                <Field label="Password" hint="Forgotten it? Ask your IT admin for a new one.">{(id) => <input id={id} name="password" type="password" required autoComplete="current-password" />}</Field>
                <ErrorNote error={password.error} />
                <button className="primary" disabled={password.isPending || password.isSuccess}>Sign in</button>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
