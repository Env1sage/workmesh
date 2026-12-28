import type { Metadata } from 'next';
import { AGENCY_NAME } from '@workmesh/contracts';
import { Suspense, type ReactNode } from 'react';

export const metadata: Metadata = { title: `${AGENCY_NAME} · Client portal` };

export default function PortalLayout({ children }: { children: ReactNode }) {
  return <Suspense>{children}</Suspense>;
}
