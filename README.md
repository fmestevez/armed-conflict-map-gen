# Armed Conflict — Map Generator

A browser tool for generating custom hex maps for the [*Armed Conflict*](https://armed-conflict.com/) board game
by [Bockholm Games](https://bockholmgames.com/),
checking how balanced they are, and exporting print-ready files for a print shop
(card stock, large-format sheets or mounted boards).

Everything runs client-side (React + Vite + Web Workers), so it deploys to Vercel as a static site.

## Features

- **Generation**: columns and rows, flat- or pointy-top hexes, terrain mix (fields / forest / hills / water),
  region size, water layout (coast, lakes, scattered, none), number of cities, road links, dead-end side roads.
  Land is always connected, because units can't cross water. Same seed, same map.
- **Art styles**: *Plain colours* (like the original board), *Topographic* (contours, hillshade, vegetation stipple,
  built-up areas) and *Satellite imagery* (procedural crops, canopy, relief and towns).
- **Procedural towns**: an organic old-town core of courtyard blocks, main streets that follow the roads
  entering the city, an optional ring road, districts with their own street grids, parks and industrial
  areas, and buildings that thin out from terraces to houses with gardens toward the edge of town.
- **Road colours**: pick the road colour and outline colour (or keep the style's defaults).
- **Grid styles**: separated tiles (original), thin or bold lines, corner ticks, shaded edges.
- **Natural terrain edges** (optional): coastlines, forests and hills spill organically across hex borders,
  and cities become irregular towns surrounded by farmland. This is visual only: the inner part of every
  hex always shows its own terrain, and the grid lines still mark the game areas.
- **Labels**: coordinates around the edge and/or in every hex (`C7`, `C-07`, `0307`, `3,7`), terrain names,
  defence values, city names, a legend (right or bottom) with a title and a 10 km scale bar.
- **Scale**: hex size in mm (across flats), border margin, or "fit board to" a target size (A1, 36×24 in, …).
- **Preview**: zoom with the mouse wheel (around the cursor) or trackpad pinch; drag to pan.
- **Hand editing**: paint terrain, drag roads, add or remove cities, undo/redo.
- **City names**: click a city on the map (Inspect tool) or a name in the Cities table to rename it,
  🎲 for a random name, or re-roll all names at once.
- **Balance analysis**, based on the rules (defence benefits 1/2/3/4, roads give unlimited movement,
  fields-to-fields crossings, water impassable, snake-draft city assignment for 2–6 players):
  - *City quality*: how evenly strong the cities are (defensive ring, spacing, hinterland, road links)
  - *Draft fairness*: simulated snake drafts; strength of each seat
  - *City spacing*, *board symmetry*, *connectivity*
  - warnings (adjacent cities, easily encircled cities, cities with no road, unassigned cities…)
  - "Improve balance" tries many city/road layouts on the same terrain and keeps the best one
  - a map overlay showing the simulated draft or each city's hinterland
- **Print export**
  - **Full sheet** PDF at true size with bleed and crop marks (large-format / mounted board)
  - **Panels** PDF: the board split into N×M panels, each with its own bleed (folding or jigsaw boards)
  - **Tiled** PDF on A4 / A3 / SRA3 / Letter / Tabloid with overlap guides (card stock)
  - PNG with DPI metadata, at 150–400 dpi
  - Save and open the map as JSON

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests (generation, balance, hex math, print planning)
npm run build    # static build in dist/
```

## Deploy to Vercel

Vercel detects Vite automatically (`vercel.json` is included too):

```bash
npx vercel        # preview deployment
npx vercel --prod # production
```

Or push the repo to GitHub and import it at vercel.com/new. No environment variables are needed.

## Layout

```
src/core/     generation, hex math, balance analysis, editing (pure TS, unit-tested)
src/render/   layout, per-pixel terrain painter (runs in Web Workers), vector layer (roads, labels, legend)
src/export/   print planning and PDF / PNG export
src/ui/       React UI
reference/    (local only, git-ignored) the rulebook and original board image
```

Rendering is defined in millimetres, so the preview is a low-resolution version of the print file.
Exports are rendered in 2048 px tiles, which keeps large boards within browser canvas limits.

## About the game

*Armed Conflict* is designed and published by [Bockholm Games](https://bockholmgames.com/).
For the game, its rules and where to buy it, see the official website: [armed-conflict.com](https://armed-conflict.com/).
All rights to *Armed Conflict* are owned by [Bockholm Games](https://bockholmgames.com/).
This map generator is an unofficial fan-made tool and is not affiliated with or endorsed by the publisher.

Made with ❤️ by [**@theboardgamesfamily**](https://www.instagram.com/theboardgamesfamily/).
