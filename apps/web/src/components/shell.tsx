'use client';
import { isHr, ROLE_LABELS } from '@workmesh/contracts';
import { useQuery } from '@tanstack/react-query';
import { Activity, IdCard, AtSign, Briefcase, CalendarDays, ChartColumn, CircleCheck, House, LogOut, Mail, Menu, Network, ReceiptIndianRupee, Search, UserCheck, Users, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, queries, RETURN_TO } from '@/lib/api';
import { GateArt, Logo } from './brand';
import { Jump } from './jump';
import { PasswordForm } from './password';
import { TaskActionsProvider } from './task-actions';
import { Avatar, ErrorNote, Skeleton } from './ui';

export async function signOut() {
  await api('auth/sessions/current', 'DELETE');
  // Unsent emails must not stay behind on a shared computer.
  for (const key of Object.keys(localStorage)) if (key.startsWith('workmesh:draft:')) localStorage.removeItem(key);
  location.href = '/sign-in';
}

export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [jumping, setJumping] = useState(false);
  const me = useQuery(queries.me);
  const isClient = me.data?.person.role === 'client';
  const clients = useQuery({ ...queries.clients, enabled: !!me.data && !isClient });
  const signedOut = me.error instanceof ApiError && me.error.status === 401;
  useEffect(() => { if (!signedOut) return;
    localStorage.setItem(RETURN_TO, location.pathname + location.search);
    router.replace('/sign-in');
  }, [signedOut, router]);
  useEffect(() => { if (isClient) router.replace('/portal'); }, [isClient, router]);
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setJumping(true); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  if (me.error && !signedOut) return <main className="center"><ErrorNote error={me.error} /></main>;
  if (!me.data || isClient) return <main className="center"><Skeleton /></main>;
  if (me.data.mustChangePassword) {
    return (
      <main className="gate">
        <GateArt />
        <div className="gate-form"><div className="stack">
          <div><h1>Choose your password</h1><p className="muted">Nobody else will know it, not even your IT admin.</p></div>
          <PasswordForm first />
          <button className="ghost" onClick={signOut}>Sign out</button>
        </div></div>
      </main>
    );
  }
  const { person, can } = me.data;
  const groups: { label: string; items: { href: string; label: string; icon: LucideIcon; show: boolean; count?: number }[] }[] = [
    { label: 'Work', items: [
      { href: '/', label: 'Home', icon: House, show: true },
      { href: '/inbox', label: 'Inbox', icon: Mail, show: me.data.hasMail, count: me.data.unreadMail },
      { href: '/my-tasks', label: 'My tasks', icon: CircleCheck, show: true },
      { href: '/calendar', label: 'Calendar', icon: CalendarDays, show: true },
      { href: '/clients', label: 'Clients', icon: Briefcase, show: true },
      { href: '/me', label: 'Leave and pay', icon: IdCard, show: true },
    ] },
    { label: 'Agency', items: [
      { href: '/invoices', label: 'Invoices', icon: ReceiptIndianRupee, show: can.seeInvoices },
      { href: '/reports', label: 'Reports', icon: ChartColumn, show: can.seeReports },
      { href: '/hr', label: 'HR', icon: UserCheck, show: isHr(person.role) || person.role === 'head' },
      { href: '/teams', label: 'Teams', icon: Network, show: can.seeDirectory },
      { href: '/people', label: 'People', icon: Users, show: can.seeDirectory },
      { href: '/mail-setup', label: 'Company mail', icon: AtSign, show: can.manageMail },
      { href: '/activity', label: 'Activity log', icon: Activity, show: can.seeActivity },
    ] },
  ].map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length);
  const isHere = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)) || (href === '/clients' && /^\/[cl]\//.test(pathname));

  return (
    <div className="shell">
      <header className="topbar">
        <Link href="/" aria-label="Home"><Logo /></Link>
        <span className="row">
          <button className="icon" aria-label="Go to" onClick={() => setJumping(true)}><Search size={20} /></button>
          <button className="icon" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
        </span>
      </header>
      <nav className={menuOpen ? 'sidebar open' : 'sidebar'} aria-label="Main">
        <div className="row between">
          <Link href="/" aria-label="Home"><Logo /></Link>
          {menuOpen && <button className="icon" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={20} /></button>}
        </div>
        <button className="jump" onClick={() => { setMenuOpen(false); setJumping(true); }}><Search size={16} aria-hidden />Go to…<kbd>Ctrl K</kbd></button>
        {groups.map((g) => (
          <div key={g.label} className="nav-group">
            <h2>{g.label}</h2>
            {g.items.map(({ href, label, icon: Icon, count }) => (
              <Link key={href} href={href} className="nav" aria-current={isHere(href) ? 'page' : undefined}><Icon size={18} aria-hidden />{label}{!!count && <span className="count">{count}</span>}</Link>
            ))}
          </div>
        ))}
        <footer className="row">
          <Avatar person={person} />
          <div className="grow"><strong>{person.name}</strong><div className="muted small">{ROLE_LABELS[person.role]}</div></div>
          <button className="icon" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={16} /></button>
        </footer>
      </nav>
      <main className="content"><TaskActionsProvider>{children}</TaskActionsProvider></main>
      {jumping && <Jump pages={groups.flatMap((g) => g.items)} clients={clients.data ?? []} onClose={() => setJumping(false)} />}
    </div>
  );
}
