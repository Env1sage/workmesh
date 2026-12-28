'use client';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { GateArt } from '@/components/brand';
import { ErrorNote } from '@/components/ui';
import { afterSignIn, api } from '@/lib/api';

export default function Verify() {
  const signIn = useMutation({
    mutationFn: () => api('auth/sessions', 'POST', { token: location.hash.slice(1) }),
    onSuccess: afterSignIn,
  });
  return (
    <main className="gate">
      <GateArt />
      <div className="gate-form"><div className="stack">
        <h1>You’re almost in</h1>
        <ErrorNote error={signIn.error} />
        {signIn.error ? <Link href="/sign-in">Get a new link</Link> : <button className="primary" disabled={signIn.isPending || signIn.isSuccess} onClick={() => signIn.mutate()}>Continue to WorkMesh</button>}
      </div></div>
    </main>
  );
}
