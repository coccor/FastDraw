# Editor

The editor runs in the browser at https://fastdraw.dev/edit/. It is a static site with no server: it reads and writes `.fdraw` files on your computer.

<p align="center">
  <img src="../assets/editor.png" alt="The FastDraw editor with a deployment diagram open, a row inside the load balancer selected and its style panel on the left" width="860">
</p>

In Chrome and Edge the editor saves in place and re-reads the file about once a second, so an
agent and a person can work on the same diagram at the same time. Other browsers keep changes in
memory and download the result. Nothing is uploaded; there is no server.

A diagram's numbers are points (pt). At 100% zoom the canvas draws a point 1.25 times its size (5/3 of a CSS
pixel), so a box's 12pt name reads at 20px; an exported SVG shows the diagram at 80% of that. Ctrl+0 goes back to 100%. A newly opened diagram is centred and zoomed to fill the part of
the window the toolbar, the panels and the bars along the bottom leave free (up to 160%); the Fit button beside
the zoom, or Shift+1, does the same at any time. Clicking the zoom percentage opens a menu with **Zoom to 100%**,
**Fit to screen** and **Fit to width** (Shift+2). Fit to width fills the free width with the drawing (up to 160%),
for a tall page read from top to bottom; when the drawing at that zoom is taller than the free part of the window,
what is at the middle of that part stays there, and the drawing still reaches its top and bottom edges. From the
keyboard, Enter opens the menu and the up and down arrows go through it, stopping at its ends; Enter presses a menu item or anything else in the menu. With the focus outside an open menu (after a right-click) an arrow closes it and nudges the selection, and a press anywhere outside a menu closes it. On another button, Enter opens the selected element's text when one is selected and presses the button otherwise; Space pans, as it does anywhere. On a phone (480px wide or less) the bar
leaves out the Fit button, which is in this menu, and the theme switch, which is in the main menu. The style panel opens over the
left of the canvas while something is selected; Escape closes it.

A card (a box with `|` rows) lists its rows in the panel. The button before each row makes it a plain row, a
numbered item or a bullet (`list=num`, `list=dot`). **Fit rows** gives the card the height of its rows
(`Wxauto` in the file) and **Fixed height** keeps the height it has now. Dragging a fitted card's left or right
edge keeps it fitted, and its long rows wrap to the new width; making it taller or shorter, by its top, bottom or a
corner, fixes its height. Changing one row in the panel keeps the other rows' properties in the order they were written.

A position placed from what is above it (`at 80,below+24`, `at 316,intro.bottom+28`, `bottom=below+40`, a line
point `80,below+10`) stays that way when you move, resize, align or rotate the element: only its number changes,
and an element moved together with what it follows keeps its gap. In a file with such positions, Bring to front
and Send to back move the element's line only past the farthest element of its kind it overlaps, and Bring forward
and Send backward only past the nearest one (an element that overlaps none of its own kind, such as a section's sheet, stays), since
the order of the lines there is also what `below` counts. When an edit would make one land somewhere else, because what it
followed is deleted or moved after it in the file, the editor writes its number again, or a plain position when it
follows nothing, so the rest of the page stays where it was. A copy (duplicate or paste) is written at plain numbers, and a sheet's copy keeps its height.

A box that opens another diagram (`opens="./checkout.fdraw"` in the file) has two cards behind it. A click on the
cards goes to that diagram, in the same tab; a click on the box selects it, as on any other. Ctrl+click (Cmd on a
Mac) anywhere on the box goes in too, as does Ctrl+Enter with it selected, and Alt+← goes back one. The path beside the
menu button shows the way there and leads back, and each diagram keeps its undo history while the tab is open. In
the panel, **Opens** picks the diagram from the open folder, or takes a path when no folder is open. A diagram
opened on its own (a single file, a pasted text, a link) asks for its folder first, which Chrome and Edge can open.
The local editor below draws the cards but does not follow them.

**Diagrams**, the third tab of the sidebar on the right, shows the open folder's diagrams as a tree: under each one, those
its boxes open, by the text on the box. The open one is marked, and a click goes to any other in the same tab. A diagram
that two boxes open is under both. Diagrams that no box opens, and that open none, are listed under **Not linked**; with
`fastdraw open` there are none, as it shares only linked ones. The tab is there only when some diagram links to
another. The files are read again when the window gets the focus. A file over 1 MB is listed without
the ones its boxes open.

A table shows its name, the text in its header, in the panel's **Name** field, above its rows; Shift+Enter starts a
second header line, as in `"«interface»\nPaymentMethod"`. Double-clicking the header edits the same name on the canvas.

A double-click on a box, a line's label or a zone's empty inside edits its text in place. Two presses on one
element count as a double-click when the second comes within 450 ms of the first, timed by when each press
happened rather than when the page got to it, so a page busy redrawing still counts one. Some presses are counted
wrongly today: a press within 450 ms of a click or a drag on the same element opens the edit instead of starting a
drag; a second finger or a palm on the same element counts as the second click; a second tap the system cancels
leaves the edit to open on the next release, wherever it is; and below 100% zoom a second press close to a box's
edge lands on its resize strip.

`fastdraw open diagram.fdraw` is the one-step way in, in any browser: it shares that diagram, the diagrams it
names with `opens=` and the ones those name, and only the files they need (the look file each names, that look's dark look,
and their fonts and icons), with the
editor from a small server on `127.0.0.1` (a random link, answered only for this computer's own name).
Links are followed only inside the diagram's own git repository, or its own folder when it is in none,
and not to files over 2 MB. Nothing else in the folder is listed, read or written: no diagram that is not linked, and no new files. What is
shared is fixed when it opens: point the diagram at another look file, or a box at another diagram, and run
`fastdraw open` again to load it. The
look may sit in a folder above the diagram, like `look "../../looks/team.look"`, but not above the folder the
command runs in. It opens the browser at the diagram and writes edits back to the `.fdraw` file. The files
never leave the computer.

It asks once which editor to use, and remembers the answer (`--editor hosted` or `--editor local` changes it):

- **hosted**, the editor at https://fastdraw.dev/edit/: the full icon set, the dark theme, the look picker
  with looks from GitHub, and templates. The server's link and token go after the `#` in its address, so they
  never reach fastdraw.dev. Chrome may ask once to let the page reach apps on this device.
- **local**, a smaller build of the same editor (`npm run build:local`, shipped in the package as
  `dist-local/`) that the command serves itself, so nothing is asked of fastdraw.dev and it works offline. Its
  icon picker offers 24 everyday icons in outline; a diagram still draws its look's own icons and the 128
  built-in icons that ship by default, but another built-in icon is left out, with a warning that the
  editor at fastdraw.dev draws it. It has the light theme only, no look picker and no templates; it draws whatever look the file names, and its
  look tab says to ask the agent for another. A bar at the bottom, the menu's
  **Open on fastdraw.dev** and the start page lead to the site; **Open there** opens a copy in the hosted
  editor, whose edits are not saved to the file.

`--editor http://localhost:5173/edit/` points it at another copy of the hosted editor, such as a dev server.

`npm run build:editor` writes the website to `dist-editor/` as a static site you can host anywhere: the
landing page at `/`, the editor at `/edit/`, `embed.js` (below), and the guide for agents at `/llms.txt`
and `/guide/<kind>.md`.
