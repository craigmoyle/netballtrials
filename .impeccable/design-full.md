---
name: Chisholm Netball Trials
description: "The Sideline Clipboard: a calm, practical workspace for running netball trials."
colors:
  chisholm-blue: "#618ec8"
  light-blue: "#a9bfe1"
  deep-plum: "#511631"
  dark-plum: "#3c1025"
  ink: "#211b20"
  paper: "#ffffff"
  canvas: "#f0f5fc"
  line: "#78869a"
  placeholder-ink: "#4f4b55"
  focus-amber: "#a65c00"
  invalid-border: "#9c1c26"
  camera-background: "#161216"
  success-ink: "#103f2b"
  success-surface: "#dff2e8"
  warning-ink: "#4d3500"
  warning-surface: "#fff0bf"
  error-ink: "#721a20"
  error-surface: "#fde9e9"
  warning-panel: "#fff3d0"
  warning-border: "#a65c00"
typography:
  display:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(2.25rem, 7vw, 4.5rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  headline:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.75rem, 4vw, 2.5rem)"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.25rem, 3vw, 1.6rem)"
    fontWeight: 700
    lineHeight: 1.2
  body:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "1rem"
    fontWeight: 650
    lineHeight: 1.5
  public-trial-title:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.25rem, 2vw, 1.5rem)"
    fontWeight: 700
    lineHeight: 1.2
  scan-result:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "clamp(1.5rem, 5vw, 2.5rem)"
    fontWeight: 800
    lineHeight: 1.2
  game-section:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "1.2rem"
    fontWeight: 700
    lineHeight: 1.2
  game-table:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "0.92rem"
    fontWeight: 400
    lineHeight: 1.5
  game-table-mobile:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "0.84rem"
    fontWeight: 400
    lineHeight: 1.5
  consequence-note:
    fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  tight: "0.2rem"
  standard: "0.25rem"
  button: "0.3rem"
components:
  button-primary:
    backgroundColor: "{colors.deep-plum}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "0.55rem 1rem"
  button-primary-hover:
    backgroundColor: "{colors.dark-plum}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.deep-plum}"
    typography: "{typography.label}"
    rounded: "{rounded.button}"
    padding: "0.55rem 1rem"
  form-control:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.standard}"
    padding: "0.55rem 0.7rem"
    width: "min(100%, 36rem)"
  app-bar:
    backgroundColor: "{colors.chisholm-blue}"
    textColor: "{colors.ink}"
    padding: "0.75rem clamp(1rem, 4vw, 3rem)"
  public-banner:
    backgroundColor: "{colors.chisholm-blue}"
    textColor: "{colors.ink}"
    padding: "clamp(2rem, 7vw, 4rem) 0"
  table-head:
    backgroundColor: "{colors.light-blue}"
    textColor: "{colors.ink}"
  error-summary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.standard}"
    padding: "1rem 1.25rem"
  message-confirmation:
    backgroundColor: "{colors.light-blue}"
    textColor: "{colors.ink}"
    rounded: "{rounded.standard}"
    padding: "1rem 1.25rem"
---

# Design System: Chisholm Netball Trials

## Overview

**Creative North Star: "The Sideline Clipboard"**

Treat the interface like a calm, practical match-day clipboard. Committee members should scan registrations, court assignments and player numbers quickly, while families get clear next steps on a phone. The Chisholm wordmark and blue-and-plum palette provide recognition. Keep the rest straightforward so the trial information leads.

Public pages should feel welcoming and reassuring. Admin pages favour clear status, compact workflows and data that is easy to explain. Printed selectors carry the same hierarchy onto paper, with strong grids, writable fields and team-colour names that remain useful in greyscale.

**Key Characteristics:**
- Keep layouts operational, task-first and built from familiar controls.
- Use blue for the club shell and plum for actions and links.
- Prioritise legibility in data tables and print sheets, not decoration.
- Use one system sans-serif stack across screens and forms.

## Colours

Use Chisholm Blue for the shell, Deep Plum for actions and Light Blue to distinguish data surfaces. Ink and paper do most of the reading work. Reserve state colours for feedback.

### Primary
- **Deep Plum** — the primary action and link colour; use the darker plum for hover and pressed emphasis.

### Secondary
- **Chisholm Blue** — the application header and public home banner.

### Tertiary
- **Light Blue** — table headers and low-emphasis information surfaces.

### Neutral
- **Ink** — body text and headings.
- **Paper** — form fields, error summaries and other white surfaces.
- **Canvas** — the page background.
- **Line** — dividers and control borders.

**Focus and status:** Use Focus Amber for focus and Invalid Border for invalid controls. Placeholder Ink keeps hint text readable. Camera Background sits behind the scanner feed. Use separate green, ochre and red text/surface pairs for success, warning and error messages. They communicate state, not decoration. Browser theme-color metadata is a legacy exception; the CSS palette and Deep Plum token are the visual source of truth.

### Named Rules
**The Written Colour Rule.** Always pair a team-colour swatch with its written name. Greyscale printing must preserve the distinction between teams.

**The One Accent Rule.** Deep Plum carries the main action; Chisholm Blue belongs to the shell and broad club surfaces. Keep both purposeful.

## Typography

**Display Font:** System UI with the native sans-serif fallbacks defined in the token layer.

**Body Font:** The same system UI stack and native fallbacks.

**Label/Mono Font:** No separate label or monospaced family; labels use the same sans-serif voice.

**Character:** Familiar and neutral, with firm weights for labels and headings. Type should support quick scanning, not add a separate editorial voice.

### Hierarchy
- **Display** — the oversized public-home headline.
- **Headline** — page titles such as Events and Full Game List.
- **Title** — section headings and panels.
- **Body** — event details, helper copy and dense player data.
- **Label** — form labels, navigation and primary controls.
- **Public trial title** — headings for individual trial listings.
- **Scan result** — prominent scanner feedback.
- **Game section** — event and court headings in the Full Game List.
- **Game table** — compact game data, with a smaller mobile position-table scale.
- **Consequence note** — compact explanatory copy beside consequential Admin actions.

Use the display scale only on the public home page. Keep the hierarchy tighter in Admin screens. Limit prose to a readable measure where practical. Let data tables run wider and scroll within their own region.

### Named Rules
**The Single Voice Rule.** Do not introduce a display font or an unrelated type family; the interface uses one system sans-serif stack.

## Layout

Centre the app shell in a responsive container with a one-rem minimum side gutter and a 76-rem maximum width. Cap standard pages at 62rem, the public page container at 52rem and forms at 44rem. Keep public reading copy near 70ch. Present public trial details in two columns, then stack them on narrow screens.

Keep global Admin navigation at the top. The Full Game List uses a desktop sidebar, which collapses at or below the 56-rem breakpoint. At or below 38rem, adapt the header and data tables for phones. Wide reports scroll inside their own table region rather than widening the page. Print schedules in A4 landscape, with one court per page.

## Elevation & Depth

Keep the system flat. It has no box-shadow vocabulary. Build hierarchy with blue and white surfaces, restrained plum accents, borders and spacing. Use focus rings and status panels to communicate state rather than making the interface float above the page.

### Named Rules
**The Flat Surface Rule.** Use borders and tonal surfaces for structure; do not add shadows to controls or panels.

## Shapes

Keep most surfaces square-edged. Give inputs and information panels a small radius, and make buttons only slightly softer. Keep tables and print grids square. Use thin borders in the app and darker borders in paper layouts so handwriting fields stay clear.

## Components

### Buttons
Use a solid plum fill and white text for primary buttons. Secondary buttons use a white surface with plum text and outline. Darken plum on hover and make disabled actions visibly recede. Keep a high-contrast keyboard focus ring on every control.

### Inputs and fields
Place labels above native inputs and selects. Use a white field surface, ink text and a line border. Add a red border and concise message for invalid fields. Keep fields full-width within the form, then let the form set the measure.

### Navigation
Use Chisholm Blue for the app bar, with dark links, a plum lower rule and the club wordmark on a white panel. Keep navigation text underlined, except for the wordmark and button-style calls to action. Wrap the mobile header instead of shrinking its controls.

The three Full Game List views—Full Game List, Player Statistics and Player Reference—are navigation items, not a native select. Keep them visible and directly selectable on desktop and mobile, with a clear active state and keyboard operation. Do not hide these core views behind a dropdown. Player Statistics include Games, Position 1/2/3, Other, Unique opponent games and Repeat-opponent games, with chosen positions beside each player name. Every column is sortable. On narrow screens, each player becomes a readable summary card rather than a shrunken table. Direct opponents are GS–GK, GA–GD, WA–WD and C–C. Unique opponent games counts appearances against opponents faced once; Repeat-opponent games counts every appearance against opponents faced more than once. Their sum equals Games, while repeated-pairing rows show meetings for each pair.

Player Reference is a full-width report on wide screens: event/revision context sits above the table, the sidebar is removed from the report topology, and round columns consume available width. Player and Number remain frozen while scrolling, and the dedicated print/PDF presentation is preserved.

Club Audit Log is a direct, Admin-only destination for attributable changes across retained events, with an event filter and a compact chronological table.

Player History is a direct, Admin-only destination for cross-event history. Search exact player name and date of birth to list possible matching event registrations, but do not silently merge records, save identity links or create permanent player accounts. Clearly tell the Admin to verify a match before interpreting records as one child's progression. Show a chronological event timeline with season, division, association, position choices, attendance, event-specific Number, game/court/position history and opponent-variety measures. Do not show parent contacts, payment identifiers or safeguarding notes. Results are limited to registrations still within the four-year application-retention period.

Expose Communications as a direct Admin destination and from the event workflow. Keep the workflow groups and their links visible when the tools menu is open on mobile; do not nest core destinations behind another disclosure.

### Lists and tables
Public trial entries are separated by rules, not cards. Tables use a Light Blue header and plain ink text. The game list, statistics and reference views use captions and row/column headers; mobile tables scroll within their own region. Participant lists show the assigned Number next to the player's name wherever it exists; before check-in, show a clear unassigned state rather than implying a Number has been issued.

### Member associations
Manage the association name and its primary contact name and email together. Keep contact details clearly labelled and restricted to the Admin workspace; they are not part of parent registration or volunteer check-in views. Deactivating an association does not erase its contact; retain the contact until an Admin changes or clears it.

### Communications workspace
Use one Communications workspace for event participants and member-association contacts. Make the audience choice explicit, then show searchable, filterable recipients in a readable list with a selection control. Include Number when assigned, player name, association and relevant registration/check-in context in participant rows. Let filters and individual include/exclude controls get the Admin to the intended audience without exposing one family's contacts to another.

Keep reusable templates, send scheduling and delivery history inside the Communications workspace. Before sending or scheduling, show the selected audience and recipient count. Scheduled sends use Australia/Melbourne time and expose their next-send time, status, edit/cancel action and delivery outcome. Failed or ambiguous delivery recovery stays with its message history; retrying an ambiguous result requires confirmation because it may duplicate email.

### Privacy and security panel
The public home page ends with one bordered Light Blue panel, capped at 44rem. It holds a single-column list, not cards: each point has a small drawn icon in its own left column, a short heading and plain sentences that wrap naturally on phones. Icons are inline SVG on a 24px grid, shown at 1.5rem with a 1.75 stroke in Deep Plum, and hidden from screen readers because the heading carries the meaning. Links to Manage registrations, the club email and the Privacy notice follow the list. The same layout serves phones and desktop. Use `PRODUCT.md` for the rules behind both the panel and the full Privacy notice.

Distinguish the deadline to confirm from the time the record is deleted. Explain the extra time after an Admin corrects an email address alongside the deadline. Under “You stay in control”, separate what families can still see from what they can change. Name the eligible registration statuses and explain when check-in or number allocation ends editing and withdrawal.

### Feedback panels
Put validation summaries in a plain white panel with a plum outline. Use red for invalid controls and scan errors, ochre text on pale yellow for warnings, and green for successful updates. Keep these treatments restrained and always include words, not colour alone.

### Printed selectors
Selectors and the blank game sheet are landscape paper forms. Put Team A and Team B side by side with swatches and written bib-colour names. Player rows show Number, choices, Rating and Notes/Feedback. Offer mirrored GS–GK/GK–GS selector-row order, the reverse, or GS–GK on both sides. Add a Not playing this round list with Number to round handouts. Preserve swatches in print/PDF with `print-color-adjust`; written names must remain readable in greyscale. Keep the grid and writing areas printable.

## Do's and Don'ts

### Do:
- **Do** preserve the supplied club wordmark and its white backing.
- **Do** use Number for a player's assigned identifier; reserve “bib colour” for team uniforms.
- **Do** pair each team-colour swatch with its written name.
- **Do** retain visible keyboard focus and text labels for statuses.
- **Do** keep the public form calm and the Admin tables dense but readable.
- **Do** keep each deadline and its exceptions together in the home page’s Privacy & security panel and the full Privacy notice.

### Don't:
- **Don't** use colour as the only team identifier.
- **Don't** add decorative photography, remote fonts or unprovided brand assets.
- **Don't** add drop shadows, gradients or rounded-card scaffolding to the otherwise flat interface.
- **Don't** treat the legacy browser theme-color metadata as the canonical plum for interface components.
