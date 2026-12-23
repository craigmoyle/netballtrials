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
  privacy-panel:
    backgroundColor: "{colors.light-blue}"
    textColor: "{colors.ink}"
    rounded: "{rounded.standard}"
    padding: "1rem 1.25rem"
---

# Design System: Chisholm Netball Trials

<!-- impeccable:design-map -->
Name: Chisholm Netball Trials
Colors: primary: deep-plum #511631; secondary: chisholm-blue #618ec8; tertiary: light-blue #a9bfe1; surface: camera-background #161216; neutral: ink #211b20; focus: focus-amber #a65c00 (+14 more in the sidecar)
Fonts: system-ui (display, headline, title, body, label, public-trial-title, scan-result, game-section, game-table, game-table-mobile, consequence-note)
Radius: tight 0.2rem, standard 0.25rem, button 0.3rem
North Star: "The Sideline Clipboard"
Rules:
- The Written Colour Rule. Always pair a team-colour swatch with its written name.
- The One Accent Rule. Deep Plum carries the main action; Chisholm Blue belongs to the shell and broad club surfaces.
- The Single Voice Rule. Do not introduce a display font or an unrelated type family; the interface uses one system sans-serif stack.
- The Flat Surface Rule. Use borders and tonal surfaces for structure; do not add shadows to controls or panels.
Don't:
- Don't use colour as the only team identifier.
- Don't add decorative photography, remote fonts or unprovided brand assets.
- Don't add drop shadows, gradients or rounded-card scaffolding to the otherwise flat interface.
- Don't treat the legacy browser theme-color metadata as the canonical plum for interface components.
Do:
- Do preserve the supplied club wordmark and its white backing.
- Do use Number for a player's assigned identifier; reserve “bib colour” for team uniforms.
- Do pair each team-colour swatch with its written name.
- Do retain visible keyboard focus and text labels for statuses.
- Do keep the public form calm and the Admin tables dense but readable.
- Do keep each deadline and its exceptions together in the home page’s Privacy & security panel and the full Privacy notice.
Full: .impeccable/design-full.md (read a section when you need its detail)
