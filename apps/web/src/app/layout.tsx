import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import '@fontsource-variable/instrument-sans';
import './globals.css';
import { Providers } from './providers';

export const metadata: Metadata = { title: 'WorkMesh', description: 'Clients, tasks and approvals in one place.' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page needs its own script code from proxy.ts, so none can be built ahead.
  await connection();
  return <html lang="en"><body><Providers>{children}</Providers></body></html>;
}
