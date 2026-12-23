import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

export function ClubLogoLink(): ReactElement {
  return (
    <Link className="app-brand" to="/" aria-label="Trials home">
      <img src="/chisholm-netball-logo.svg" alt="Chisholm Netball logo" width={171} height={62} />
    </Link>
  );
}

export function PublicAccessNav(): ReactElement {
  return (
    <nav className="app-nav public-access-nav" aria-label="Parent, staff and volunteer access">
      <div className="public-access-group" role="group" aria-label="Parents and guardians">
        <span className="public-access-label">Parents and guardians</span>
        <Link to="/manage-registration">Manage registrations</Link>
      </div>
      <div className="public-access-group" role="group" aria-label="Staff and volunteers">
        <span className="public-access-label">Staff &amp; volunteers</span>
        <Link to="/admin">Admin sign-in</Link>
        <Link to="/check-in">Volunteer check-in</Link>
      </div>
    </nav>
  );
}

export function SkipToMainLink(): ReactElement {
  return <a className="skip-link" href="#main-content">Skip to main content</a>;
}

export function PublicSiteHeader(): ReactElement {
  return (
    <>
      <SkipToMainLink />
      <header className="app-header public-site-header">
        <ClubLogoLink />
        <PublicAccessNav />
      </header>
    </>
  );
}

export const CLUB_EMAIL = 'chisholmnetball@gmail.com';

export function PublicSiteFooter(): ReactElement {
  return (
    <footer className="public-site-footer">
      <p>Questions about a registration or a payment? <a href={`mailto:${CLUB_EMAIL}?subject=Trials%20registration`}>Email the club at {CLUB_EMAIL}</a>.</p>
      <p><a href="/privacy" target="_blank">Privacy notice (new tab)</a></p>
    </footer>
  );
}
