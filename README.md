# Insight Research Tree · version 0.8

A visual research tree for people and places in *Insight on the Scriptures*. The app reads your own copies of the two Insight PDFs (it-1 and it-2) on your device and builds a searchable index. Nothing is uploaded anywhere.

For now it runs on your Windows PC. Later it can be put online (for example on GitHub Pages) so it installs on iPhone, iPad, and Android too.

## Run it on your Windows PC

1. Unzip the folder somewhere permanent, such as `Documents\Insight Research Tree`.
2. Double-click **Start Insight Tree.bat**. A small black window opens and the app opens in your browser at `http://localhost:8765/`.
3. Keep the black window open while you use the app. Close it to stop.
4. The first time, click **Choose PDFs** and pick `it-1_E.pdf` and `it-2_E.pdf`. Reading takes about 30 seconds.

Your index and saved trees are stored in that browser for `localhost:8765`, so keep using the same browser. They stay there between runs and when you replace the app files with a new revision.

If Windows warns about the file when you first run it, choose **More info → Run anyway**, or right-click the .bat file → **Properties** → check **Unblock** → OK.

To load a newer printing later: **Settings → Load Insight PDFs**. You can replace one volume or both. Saved trees are kept. If a newer printing renames or removes an entry, that node is shown with a red outline.

## Using it

- **+** starts a new search. If several entries share a name (there are 31 Zechariahs), you pick which one before the tree is built.
- A new search shows only the categories found for that entry (Family 4, Places 3, Things 6…), each as a colored dot with its count. Tap a dot to open that category; nothing else grows until you choose.
- The first branch-out happens on its own. After that, tapping a circle only selects it, so you can read about it first. Click **Branch out** below the tree, or double-click the circle, to reveal its connections.
- The tree recenters on whatever you select and zooms out enough to keep the whole tree in view. Drag empty space to pan; scroll or pinch to zoom.
- **Drag a circle** to move it. Everything branched out from it moves too. **Put back** returns it to its spot.
- **Tap a branch** between two circles to see how they're connected: the passages in each entry that mention the other, with volume, page, and scriptures.
- Every circle's card below the tree lets you branch out to everything, just **people**, just **places**, or **Find** something specific. Find understands ideas, not just exact words: *family*, *sons*, *wife*, *home*, *war*, *death*, *temple*, *travel*, *prophecy*. Results grow on their own red search branch, and the rest of the tree fades back while it's selected.
- Branching out grows one limb per category: **Family** (pink), **People** (blue), **Places** (green), **Peoples & nations** (purple), **Things** (orange: animals, plants, materials, objects), **Time & festivals** (teal) and **Teachings & topics** (gray). Every entry still has its own circle on its category's limb. Tap the small dot where a limb starts to list that category; tap a category button on the card to add just that one.
- Tap a family member to see the relationship (mother-in-law, spouse, brother-in-law…).
- The **⌄** button hides the tools at the bottom; the **›** button hides the Insight text on the right. Tabs at the edges bring them back.
- When an entry mentions a name shared by several entries, the app works out which one is meant from the scriptures both entries cite. It only asks you when the entry itself involves more than one of them. **Different …?** lets you switch if a match is wrong.
- Numbers after a name (Judah 3) are Insight's own numbering for entries that share a heading.
- The **Insight panel** shows the full main entry by subheading, followed by every other entry that mentions the selection. On a phone, tap **Read in Insight** or the book icon.
- The **ⓘ** button shows or hides the legend, which explains the colors, dashed rings, badges, and dotted lines.
- **Bookmark** saves the tree, including every branch you opened and anything you moved. After that, changes save automatically.
- **Settings → Export / Import trees** saves your trees as an Insight Tree file (`.itree`) and loads them back, on this PC or another device.

## Good to know

- People and places are detected automatically from the Insight text, so a few connections will be noise and a few entries may be typed wrong.
- Your Insight data and saved trees live in the browser's local storage on this PC.
- Keep the source PDFs and any exported data to yourself, and don't host them online. The jw.org Terms of Use don't allow redistributing their content.

## Credits

PDF reading uses [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0, license in `vendor/PDFJS-LICENSE`).
