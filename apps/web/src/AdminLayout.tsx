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
  { label: 'Data breach plan', path: '/admin/help/data-breach' },
  { label: 'Release notes', path: '/admin/help/release-notes' },
];

type MenuProps = {
  id: string;
  label: string;
  className?: string;
  links: Array<{ label: string; path: string }>;
  pathname: string;
  openMenu: string | null;
  setOpenMenu: (id: string | null) => void;
};

// The open state lives in React and a closed menu renders no links, so one menu is open at most
// and a closed one can never show through, whatever the browser does with <details>.
function AdminMenu({ id, label, className = '', links, pathname, openMenu, setOpenMenu }: MenuProps) {
  const open = openMenu === id;
  return (
    <details className={`admin-nav-menu ${className}`.trim()} open={open}>
      <summary onClick={(event) => { event.preventDefault(); setOpenMenu(open ? null : id); }}>{label}</summary>
      {open ? (
        <div className="admin-nav-menu-links">
          {links.map((item) => <Link key={item.path} to={item.path} aria-current={pathname === item.path ? 'page' : undefined}>{item.label}</Link>)}
        </div>
      ) : null}
    </details>
  );
}

export function AdminLayout({ client, onSignOut }: { client: Client; onSignOut: () => void }) {
  const { pathname } = useLocation();
  const nav = useRef<HTMLElement>(null);
  const pending = useRef(false);
  // A menu is open only for the page it was opened on, so navigating closes it with no effect to race.
  const [menuState, setMenuState] = useState<{ id: string; path: string } | null>(null);
  const openMenu = menuState?.path === pathname ? menuState.id : null;
  const setOpenMenu = (id: string | null) => setMenuState(id ? { id, path: pathname } : null);
  useEffect(() => {
    if (!openMenu) return;
    const outside = (event: PointerEvent) => { if (!nav.current?.contains(event.target as Node)) setOpenMenu(null); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      nav.current?.querySelector<HTMLElement>('details[open] > summary')?.focus();
      setOpenMenu(null);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [openMenu]);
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
          <AdminMenu id="reports" label="Reports" links={reportLinks} pathname={pathname} openMenu={openMenu} setOpenMenu={setOpenMenu} />
          <AdminMenu id="setup" label="Club setup" className="admin-setup-menu" links={setupLinks} pathname={pathname} openMenu={openMenu} setOpenMenu={setOpenMenu} />
          <AdminMenu id="help" label="Help" className="admin-help-menu" links={helpLinks} pathname={pathname} openMenu={openMenu} setOpenMenu={setOpenMenu} />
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
