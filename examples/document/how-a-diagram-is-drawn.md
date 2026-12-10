# How FastDraw turns a .fdraw file into a picture

FastDraw reads a `.fdraw` text file, works out where every box, line and label goes, and draws the result as SVG, which the command line turns into a PNG. `fastdraw check` reads the same worked-out result and measures it for overlapping boxes, lines through boxes, labels on lines and text that does not fit. This document follows one file through `src/`: the parts, how the statements are read, how a line finds its path, the order things are painted in, how the PNG is written, and how `check` finds problems. It ends with a table of the files and functions involved.

## The parts

Both commands start in [`src/cli.ts`](../../src/cli.ts), which calls `loadScene` in [`src/node.ts`](../../src/node.ts) to read the diagram and the `.look` file its `look` line names. Everything then goes through the scene builder, in the accent: `buildScene` turns the text into a `Scene`, a plain object holding every shape, text and connector at its final position. `render` hands the scene to the renderer, whose SVG `cli.ts` writes out as the image file, and `check` hands the same scene to the checker, whose issues become the report printed in the terminal. Files are the grey boxes; code is white.

![The diagram file and the look go into the scene builder; its scene goes to the renderer, whose SVG becomes the image file, and to the checker, which prints a report](diagrams/how-a-diagram-is-drawn/01-parts.png)

The scene is the only input of both, and `check` measures with the renderer's own `iconBox`, `tagLayout`, `textBlock` and `legible`, so what `check` measures is what `render` draws; there is no second layout. The other places that draw a diagram use the same code from `src/`:

- the editor (`editor/src/App.tsx`) imports `buildScene`, `renderBody` and `check`;
- the `<fastdraw-diagram>` embed (`editor/src/embed/draw.ts`) and the fastdraw.dev Worker (`worker/svg.ts`) import `buildScene` and `renderSvg`;
- the VS Code extension (`vscode/src/core.ts`) imports `loadScene`, `renderSvg` and `check`.

A look is read by `parseLook` in [`src/look.ts`](../../src/look.ts) with the same statement splitter as a diagram. A diagram with no `look` line gets `defaultLook()`, made from `DEFAULT_LOOK` in [`src/defaultLook.ts`](../../src/defaultLook.ts). `readLook` reads a look from disk only when its name ends in `.look`, because a diagram file is treated as untrusted input.

## Reading the file

`buildScene` in [`src/scene.ts`](../../src/scene.ts) splits the text into statements, chooses the look, then reads each statement once, from top to bottom. What a statement holds decides what it becomes: one with `->`, `--` or `<->` becomes a connector, one whose style is a text style becomes a text, and anything else becomes a shape. The connector is in the accent because the next section follows it.

![buildScene splits the diagram text into statements, chooses the look, and turns each statement into a connector, a text or a shape](diagrams/how-a-diagram-is-drawn/02-statements.png)

### Statements and tokens

`parseStatements` in [`src/parse.ts`](../../src/parse.ts) drops blank lines and comments (`# ` at the start of a line, `//` anywhere outside quotes). An indented line joins the statement above it, which is how table and card rows (`| …`) belong to their box. `tokenize` splits a statement into quoted strings, `key=value` properties and bare words.

### What each statement becomes

A statement that names no style of the look, a text with no `at x,y`, or a connector end that cannot be read is an error with its line number, and that statement is skipped. A shape takes its size from the statement, else from its style's `size=`, else 120x48. Tables (`layoutTable`) and cards (`layoutCard`) lay out their rows here; a chart's rows are only checked here (a known kind of series, numbers, as many values as categories). Connectors are only collected in this loop, because their ends may name shapes written further down the file.

### After the loop

1. The legends are laid out last, so `like.ID=` can name any element and a legend with no size can take the drawing's width.
2. Shapes with no `at` are placed in a row under everything, with a warning.
3. The connectors are routed, as the next section shows.
4. The picture's size comes from `extent`: the box around everything drawn, 40pt clear on every side, on the 4pt grid.

A diagram has no page size; the `canvas` line only changes the background.

## Connecting the lines

Each connector is routed in `resolvePass`, inside `buildScene`. The top row happens to every line. The bottom row is the detour taken only when the simple route cuts through a box; the accent marks that detour, `routeAround` in [`src/router.ts`](../../src/router.ts).

![A connector's sides are picked, shared sides are spread, the simple route is drawn, and only if it cuts through a box does routeAround search for a way round before the label is placed](diagrams/how-a-diagram-is-drawn/03-routing.png)

### The simple route

`autoSides` picks the sides an end leaves and arrives by when the file names none:

- when one box's middle lies within the other's width, the line runs between their bottom and top;
- when it lies within the other's height, between their sides;
- otherwise it leaves the first box on the side facing the second and enters the second from above or below.

Ends that share a side and have no position of their own are spread along it, end k of N at k/(N+1), sorted by where their other ends lie, so the lines do not cross on the way out. `route` then draws the simple path: straight when the ends line up, an L when the two sides are at right angles, a Z with its step half-way when they face each other, and a U that sticks out 36pt (`loop=`) when both face the same way.

### The detour

`crosses` tests the simple path against every box that does not hold one of its end points inside it (its own end boxes count, so a route that doubles back through one is rerouted), is not drawn behind (`layer=back`) and is more than 12pt across. Only when it hits one does `routeAround` run: a shortest-path search (Dijkstra) over a grid made from the route's two ends and three tracks 12, 24 and 36pt out from each box. A step costs its length, a turn costs 30 more, and running along a stretch an earlier line already uses costs 160 more. A line with `via=` points, a curve (`route=curve`) or a U is never rerouted. When the grid would have more than 60,000 points, the simple route is kept and `check` reports it.

### Lines on lines, and labels

Lines that end on another line are routed in a second pass, after the lines they end on. `makeLabel` puts a line's label at the middle of its longest segment, above a level stretch or right of an upright one, and moves it to the other side when it would land on a box.

## Drawing the SVG

`renderSvg` in [`src/render.ts`](../../src/render.ts) writes the `<svg>` element, with the scene's extent as its viewBox and its width and height in points (a unit is 1pt, 4/3 of a CSS pixel, `PT`), and `renderBody` paints the scene in six layers, the bottom one first. The accent marks the lines: they are painted under the shapes, so a box always covers the end of a line that runs into it.

![renderBody paints the page and back shapes first, then lines, line labels, shapes, lines marked layer=front, and free text last](diagrams/how-a-diagram-is-drawn/04-paint-order.png)

Within each layer, elements are painted in file order. A filled shape first paints a patch of the paper colour under itself, so a line behind a tinted box does not show through it. Before painting, `legible` gives text that would be almost invisible on the box under it (a contrast ratio below 1.8) the box's title colour, the paper, the ink or white instead; `check` runs the same function first, so it judges the colours that are drawn. Every text is drawn with ligatures off, so `->` and `--` appear as typed, and `keepSpaces` keeps runs of spaces. A change to how anything is drawn has a twin in `crates/fastdraw-render`, the Rust port that parity tests hold to this output (`CONTRIBUTING.md`, "The Rust renderer").

## Writing the PNG

`fastdraw render` turns the SVG into a PNG with resvg (`@resvg/resvg-js`) at `--scale` pixels per point, 2 by default. It gives resvg the fonts in `fonts/` and those the look brings, through `withoutLigatureFonts` in `src/node.ts`, which writes copies with their ligatures turned off to a temporary folder. `embedPng` in [`src/embed.ts`](../../src/embed.ts) then adds a `tEXt` chunk named `fastdraw-source` that holds the diagram, its look and the icon files it uses, so the editor can open the image again without the repository; an SVG gets the same in a `<metadata>` element, and `--no-embed` leaves it out. With one file, `render` stops only on the errors `buildScene` found; with several files or a folder, it runs `check` on every file first and draws nothing if any has an error.

## How check finds problems

`check` in [`src/check.ts`](../../src/check.ts) takes the scene, starts from the errors and warnings `buildScene` met while reading (an unknown style, an icon that does not exist, a line to an id that does not exist), and adds what it measures. The five cards are the kinds of thing it measures (boxes, text in boxes, lines, labels and the writing itself); rows marked hint are hints, the others warnings. The accent marks the checker, and the report is what `cli.ts` prints.

![The scene builder hands the scene to the checker, which checks boxes, text in boxes, lines, labels and writing, and passes its issues to the report](diagrams/how-a-diagram-is-drawn/05-checks.png)

### What is measured

The checks work on the positions in the scene: box against box, each line segment against each box with `segHits` (the Liang–Barsky test the router uses too), and labels against boxes, lines and other labels. Free text is also checked against boxes, chart bars and other text. A box wholly inside another is nested, not overlapping, and `overlap=ok` on either turns the overlap check off. A line with `layer=back` or `layer=front` is not checked against boxes, and lines that start or end at the same point may share a trunk.

### How text is measured

A name is measured with `textWidth`, an estimate from the font (0.56 to 0.6 of the type size per letter for sans and mono, 0.46 for serif), so a name that fits by a hair is still reported. Wrapping (card rows, texts with `width=`) uses `measureText`, the real widths of the bundled fonts from `src/fontWidths.ts`. Contrast is the WCAG ratio, and below 1.8 text is called unreadable.

### The report

At the end the issues are sorted, errors first and then by line, and an element with no id is named "the unnamed element on line N". `report` in `cli.ts` prints each one as `file:line  level  message` with a count. The command exits with 1 when there is an error and 0 otherwise.

## Files and functions

| Part | File | Functions | What it does |
|---|---|---|---|
| Command line | [`src/cli.ts`](../../src/cli.ts) | `report`, `diagramFiles` | Reads the arguments, runs `check` or `render` on files or folders, prints the issues and sets the exit code |
| Loader | [`src/node.ts`](../../src/node.ts) | `loadScene`, `readLook`, `lookFonts`, `withoutLigatureFonts` | Reads the diagram and its `.look` from disk, finds the font files, warns about missing fonts |
| Statement splitter | [`src/parse.ts`](../../src/parse.ts) | `parseStatements`, `tokenize` | Lines to statements to tokens, for diagrams and looks alike |
| Look | [`src/look.ts`](../../src/look.ts), [`src/defaultLook.ts`](../../src/defaultLook.ts) | `parseLook`, `defaultLook`, `color` | Styles, colours, fonts and icons; the built-in look |
| Scene builder | [`src/scene.ts`](../../src/scene.ts) | `buildScene`, `autoSides`, `route`, `makeLabel`, `extent` | Statements to shapes, texts and connectors at their final positions |
| Router | [`src/router.ts`](../../src/router.ts) | `crosses`, `routeAround` | Finds a right-angled path around boxes when the simple one cuts through one |
| Renderer | [`src/render.ts`](../../src/render.ts) | `renderSvg`, `renderBody`, `legible` | Scene to SVG |
| Embedding | [`src/embed.ts`](../../src/embed.ts) | `embedPng`, `embedSvg` | Puts the diagram's source inside the PNG or SVG |
| Checker | [`src/check.ts`](../../src/check.ts), [`src/props.ts`](../../src/props.ts) | `check`, `nearProp` | Scene to a sorted list of issues |

| Level | Comes from | What happens |
|---|---|---|
| error | `buildScene`, while reading: an unknown style, a connector end that cannot be read, an icon or id that does not exist | `check` exits with 1; `render` draws nothing |
| warn | `buildScene` and `check`: overlapping boxes, a line through a box, text that does not fit or cannot be read | Printed by `check`, and by `render` when it is given several files; `check` exits with 0 and `render` still draws |
| hint | `check` only: off the 4pt grid, nearly lined up, parallel lines too close, a likely typo | Printed by `check`; `render` does not print them |
