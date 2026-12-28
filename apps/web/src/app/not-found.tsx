import Link from 'next/link';
import { Logo } from '@/components/brand';

export default function NotFound() {
  return (
    <main className="center">
      <div className="stack">
        <Logo />
        <h1>Page not found</h1>
        <p className="muted">The address may be wrong, or the page may have been removed.</p>
        <div><Link className="button primary" href="/">Go to home</Link></div>
      </div>
    </main>
  );
}
