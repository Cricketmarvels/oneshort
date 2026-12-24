# Home dashboards — design system ("Premium Sports Editorial")

The approved look for the Captain hub and Player home. It is the owner's reference picture, built inside the
existing app. It applies only inside the `.dash` wrapper on the home screen (`web-next/src/styles/app.css`); other
screens keep their current look.

## Colour

| Use | Token | Value |
|---|---|---|
| Page background | app paper | `#FAF7F3` |
| Card surface | `.d-card` | `#FFFFFF` |
| Primary action (buttons, text actions, badges, active tab) | `--d-action` | `#874713` |
| Primary action, pressed/hover | `--d-action-hover` | `#713A10` |
| Active role segment, progress bar, "done" ticks | `--d-green` | `#10472F` |
| Main text | `--d-ink` | `#241B17` |
| Supporting text | `--d-ink-2` | `#514B46` |
| Card border | `--d-line` | `#E2DED8` |
| Outlined-button and empty-card border | `--d-bronze-line` | `#D2AE8C` |
| Empty-state surface | `--d-cream` | `#FCF3E8` |
| Progress and switch track | `--d-track` | `#ECE6DD` |

Bronze is the action colour. Forest green means "the role you are in" and "progress". Neither is used for anything else.

Contrast (WCAG, computed): ink on paper 15.8:1, supporting text on white 8.6:1 and on paper 8.0:1, bronze on white
7.1:1 and on the cream card 6.5:1, white on bronze 7.1:1, white on forest green 10.7:1, idle tab label 11.7:1.

## Type

- **Serif (Cormorant Garamond):** wordmark, "Hi, name", "Match fees", "Games near you", other section headings,
  empty-state headings, the NEXT MATCH / NEXT GAME badge.
- **Sans (system UI, lining numerals):** dates, grounds, buttons, money, the role switch, tab labels, supporting text.

| Style | Size / weight |
|---|---|
| Greeting `.d-h1` | 32–36px, 600 |
| Section heading `.d-h2` | 24px, 600 |
| Date and time `.d-fact` | 22px, 700 |
| Body | 17px |
| Supporting `.d-sub` | 15px |
| Tab labels | 11px, 500 (600 when active) |

## Shape and space

- Cards: 16px radius, 1px border, no shadow.
- Primary button `.d-btn`: 50px tall, 12px radius, solid bronze, white 17px bold label, arrow.
- Secondary button `.d-btn-2`: 46px tall, 11px radius, white, 1px bronze-tint border.
- Text action `.d-link`: bronze, 600, 44px touch height, arrow.
- Role switch: full width, 52px tall, 4px inner padding, two equal segments, sliding forest-green pill.
- Photo: 3:1, full card width, `object-fit: cover`; badge top-left in an ivory pill.
- Progress bar: 9px, fully rounded.
- Page gutter 16px; 16px between cards; 24px above a section heading.

## Motion

150–220ms ease-out on presses and the role pill. Everything is switched off under "reduce motion".

## Icons

Outline, 24px box, 1.75px stroke (`web-next/src/components/dashboard/icons.tsx`). The bottom bar keeps the app's
existing icon font, outlined when idle and filled bronze for the current tab.

## Photography

Order: the match's own photo, then the fallback `public/images/batting-action.jpg` (already licensed and credited in
the app). The reference picture shows an empty pitch with stumps; no licensed photo of that exact scene is in the
project yet. Replacing the fallback is a one-file change (`FALLBACK_PHOTO` in `dashboard/parts.tsx`).
