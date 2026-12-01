# Domain docs

## Layout

Use domain documents when they exist. The current repository has system-wide ADRs under `docs/adr/`. Context-specific glossaries and ADR directories may be added later at `apps/api/`, `apps/web/` and `packages/types/`.

## Before exploring

Read the relevant files before changing a domain. If `GLOSSARY-MAP.md`, a context glossary or context ADRs do not exist, continue without blocking. Use the system-wide ADRs that exist, and add new domain docs only when terminology or a hard-to-reverse decision is actually resolved.

## Vocabulary and decisions

Use glossary terms where a glossary exists. If a change conflicts with an ADR, raise the conflict instead of silently overriding it.
