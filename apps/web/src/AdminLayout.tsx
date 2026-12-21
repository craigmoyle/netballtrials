import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import type { ApiClient as Client } from './api/client';
import { ClubLogoLink, SkipToMainLink } from './SiteNavigation';
import { CONFIRM_UNSAVED_SIGN_OUT } from './useUnsavedSignOut';

const reportLinks = [
  { label: 'Registration overview', path: '/admin/registrations' },
  { label: 'Player history', path: '/admin/player-history' },
  { label: 'Club audit log', path: '/admin/audit-log' },
];

const setupLinks = [
  { label: 'Member associations', path: '/admin/associations' },
  { label: 'Bib colours', path: '/admin/bib-colors' },
  { label: 'Settings', path: '/admin/settings' },
];

const helpLinks = [
  { label: 'Admin guide', path: '/admin/help' },
  { label: 'Release notes', path: '/admin/help/release-notes' },
];

type MenuProps = {
  label: string;
  className?: string;
  links: Array<{ label: string; path: string }>;
  pathname: string;
  register: (element: HTMLDetailsElement | null) => void;
  onOpen: (element: HTMLDetailsElement) => void;
};

function AdminMenu({ label, className = '', links, pathname, register, onOpen }: MenuProps) {
  return (
    <details ref={register} className={`admin-nav-menu ${className}`.trim()} onToggle={(event) => { if (event.currentTarget.open) onOpen(event.currentTarget); }}>
      <summary>{label}</summary>
      <div className="admin-nav-menu-links">
        {links.map((item) => <Link key={item.path} to={item.path} aria-current={pathname === item.path ? 'page' : undefined}>{item.label}</Link>)}
      </div>
    </details>
  );
}

export function AdminLayout({ client, onSignOut }: { client: Client; onSignOut: () => void }) {
  const { pathname } = useLocation();
  const menus = useRef(new Set<HTMLDetailsElement>());
  const nav = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const register = (element: HTMLDetailsElement | null) => {
    if (element) menus.current.add(element);
  };
  // Only one menu stays open at a time.
  const closeMenus = (except?: HTMLDetailsElement) => {
    for (const menu of menus.current) {
      if (!menu.isConnected) menus.current.delete(menu);
      else if (menu !== except) menu.open = false;
    }
  };
  useEffect(() => closeMenus(), [pathname]);
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (!nav.current?.contains(event.target as Node)) closeMenus(); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const open = [...menus.current].find((menu) => menu.open);
      if (!open) return;
      open.open = false;
      open.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, []);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (pending.current || !document.dispatchEvent(new Event(CONFIRM_UNSAVED_SIGN_OUT, { cancelable: true }))) return;
    pending.current = true;
    setSigningOut(true);
    setError(null);
    try {
      await client.logout();
      onSignOut();
    } catch {
      setError("Couldn't sign out. Your work is still here. Try again.");
    } finally {
      pending.current = false;
      setSigningOut(false);
    }
  }

  function blockWhileSigningOut(event: SyntheticEvent) {
    if (!pending.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div className="app-shell" inert={signingOut} onClickCapture={blockWhileSigningOut} onChangeCapture={blockWhileSigningOut} onSubmitCapture={blockWhileSigningOut}>
      <SkipToMainLink />
      <header className="app-header">
        <ClubLogoLink />
        <nav ref={nav} className="app-nav admin-nav" aria-label="Administration">
          <Link to="/admin/events" aria-current={pathname.startsWith('/admin/events') ? 'page' : undefined}>Events</Link>
          <Link to="/admin/communications" aria-current={pathname === '/admin/communications' ? 'page' : undefined}>Communications</Link>
          <AdminMenu label="Reports" links={reportLinks} pathname={pathname} register={register} onOpen={closeMenus} />
          <AdminMenu label="Club setup" className="admin-setup-menu" links={setupLinks} pathname={pathname} register={register} onOpen={closeMenus} />
          <AdminMenu label="Help" className="admin-help-menu" links={helpLinks} pathname={pathname} register={register} onOpen={closeMenus} />
        </nav>
        <button
          type="button"
          data-confirm-unsaved-navigation
          disabled={signingOut}
          onClick={() => void signOut()}
        >
          Sign out
        </button>
      </header>
      <main id="main-content" className="app-main" tabIndex={-1}>
        {error ? <p role="alert">{error}</p> : null}
        <Outlet />
      </main>
    </div>
  );
}
