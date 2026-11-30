# ValueDesk brand

For films, banners and marketing images. Everything comes from the product, so the marketing looks like the thing it
sells. The brand sheet is `desk/marketing/graphics/valuedesk-brand-sheet.png`; the values are in
`marketing/video/src/launch/brand.ts`.

## Line

**The market, on one desk.**

Say what the product does in plain words. No superlatives, no promised returns, no figure the live site does not show.

## Mark

The V of five rounded blocks (`apps/web/src/components/BrandMark.tsx`): white arms, green point on dark; ink arms, green
point on light. The tile version is the app's tab icon. Never redraw it.

**The block is the system's one shape.** Wipes, dot fields, list markers and bars are that block, with the mark's corner
(27% of its width).

## Colour

| Name | Value | Use |
|---|---|---|
| Ink | `#0b0b0b` | The app's floor. Default ground. |
| Paper | `#f7f7f5` | The light ground. Films move between ink and paper. |
| Signal | `#00b481` | The point of the V, the app's "up". One accent, for what matters now. |
| Heat | `#440154 #3b528b #21918c #5ec962 #fde725` | The liquidation heatmap's own ramp. The only big colour field. |

Heat is used in the map's proportions: mostly indigo and blue, a green body, one small hot point. Big fields of it are
always seen through ribbed glass (vertical strips, each with its own light and shade). White type sits on it, away from
the hot point.

## Type

- **Space Grotesk** 600, tight (-0.03em): headlines.
- **IBM Plex Sans** 400 and 500: sentences.
- **Asap**: numbers.

The app's three faces, always self-hosted.

## Product pictures

- Real screens of the live site, never mock-ups.
- A whole window or a whole panel, inside the frame. Nothing is cut at an edge.
- Numbers as 1,234.56 for the worldwide audience (the app's own setting; the app's default is 1.234,56).
- Anything not built yet is only ever shown heavily blurred, and labelled as coming.
- No coloured edge down one side of a card or row: a pill, a dot or a block shows state.

## Sizes

| File | Size |
|---|---|
| X header | 1500x500; keep the lower left quiet, the profile picture covers it |
| X profile | 800x800; the mark stays inside the circle |
| Link card | 1200x630 |
| Post card | 1600x900 |
| Film | 1920x1080, 60 fps, H.264 High, YUV 4:2:0, AAC LC |
