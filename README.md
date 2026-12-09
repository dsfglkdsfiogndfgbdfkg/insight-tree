# Insight Research Tree · version 2.6.2

The home screen has two buttons: **New search**, and **Good Land maps**, which opens the atlas.

A visual research tree for people and places in *Insight on the Scriptures*. The app reads your own copies of the two Insight PDFs (it-1 and it-2) on your device and builds a searchable index. Nothing is uploaded anywhere.

It is hosted on GitHub Pages and installs from there on iPad, iPhone, Android and Windows. It can also run straight from this folder on a Windows PC, as below.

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
- Tapping a circle only selects it, so you can read about it first. Click **Branch out** below the tree, or double-click the circle, to reveal its connections.
- The tree recenters on whatever you select and zooms out enough to keep the whole tree in view. Drag empty space to pan; scroll or pinch to zoom.
- **Drag a circle** to move it. Everything branched out from it moves too. **Put back** returns it to its spot.
- **Tap a branch** between two circles to see how they're connected: the passages in each entry that mention the other, with volume, page, and scriptures.
- Every circle's card below the tree lets you branch out to everything, just **people**, just **places**, or **Find** something specific. Find understands ideas, not just exact words: *family*, *sons*, *wife*, *home*, *war*, *death*, *temple*, *travel*, *prophecy*. Results grow on their own red search branch, and the rest of the tree fades back while it's selected.
- Branching out grows one limb per category: **Family** (pink), **People** (blue), **Places** (green), **Peoples & nations** (purple), **Things** (orange: animals, plants, materials, objects), **Time & festivals** (teal) and **Teachings & topics** (gray). Every entry still has its own circle on its category's limb. Tap the small dot where a limb starts to list that category; tap a category button on the card to add just that one.
- Bigger categories split into sub-branches: **Family** into Children, Spouses, Parents & ancestors, Brothers & sisters, In-laws and Other relatives; **People** into Kings & rulers, Prophets, Priests, Apostles, Officials and Others; **Places** into Cities & towns, Regions & lands, Mountains & hills, Rivers, seas & springs, Valleys & wildernesses and Other places; and so on for the other categories.
- Each level opens only when you tap it: Family shows its sub-branches as closed dots, and Children (or any other) opens when you tap it.
- Family relationships come only from plain statements in Insight (“son of David”, “David’s wife Michal”, “married Mahlon”), checked from both entries, so a person isn't called family on a guess. When a passage says just “Jesus”, the app considers Jesus Christ as well as the other men named Jesus and picks by the scriptures both entries share.
- **Close branch** folds a branch back into a single dot (the number shows how much is inside). Tap the dot to open it again.
- Tap a family member to see the relationship (mother-in-law, spouse, brother-in-law…).
- The **⌄** button hides the tools at the bottom; the **›** button hides the Insight text on the right. Tabs at the edges bring them back.
- When an entry mentions a name shared by several entries, the app works out which one is meant from the scriptures both entries cite. It only asks you when the entry itself involves more than one of them. **Different …?** lets you switch if a match is wrong.
- Numbers after a name (Judah 3) are Insight's own numbering for entries that share a heading.
- The **Insight panel** shows the full main entry by subheading, followed by every other entry that mentions the selection. On a phone, tap **Read in Insight** or the book icon.
- The **ⓘ** button shows or hides the legend, which explains the colors, dashed rings, badges, and dotted lines.
- **Bookmark** saves the tree, including every branch you opened and anything you moved. After that, changes save automatically.
- **Settings → Export / Import trees** saves your trees as an Insight Tree file (`.itree`) and loads them back, on this PC or another device.

## Timeline

- The **timeline button** beside the zoom controls (or **Timeline** on a card) opens the timeline under the tree. It shows every dated entry in the tree, in the tree's colors, and grows as you branch out. Tap a circle in the tree and its bar is highlighted; tap a bar and the tree selects that circle. Drag the small grip on top to make it taller or shorter; **Whole tree** fits everything, **Key events** adds the event markers, and the arrow hides it.
- **Full screen** opens the larger timeline explorer for the selected entry, where you can also turn on connections that aren't in the tree yet.
- In the full-screen timeline, an entry is placed in time: its bar sits under the era brackets (Pre-Flood, Post-Flood, Time of the Judges, and so on), with key events on stems and the year scale along the bottom, world powers beneath it. The scale glides into place when it opens.
- The chips across the top turn on the people, family, places, peoples, things and other entries connected to it. Each turns on with its own color, the same as in the tree.
- Solid bars are known dates; faded ends mean approximate dates; a dashed bar is an estimate (Insight gives no dates for that person, so the app places them by the dated people their entry mentions). The white dots on the subject's bar are dates printed in its Insight entry; tap one to read the sentence.
- Drag sideways to move through time (it stops where you let go), drag up and down for more rows, pinch or scroll to zoom. Tap a bar for its dates, then **Place this in time** to make it the subject, or **Show in tree**.
- Dates for the main people come from a basic Bible chronology built into the app; everything else comes from the dates in your Insight PDFs.

## Searching by Bible book, chapter or verse

**2.6:** a Bible match appears as one short line (“Ruth · Cited in 93 entries”) below the people, places and topics that match your search. Tap it to open the chapters, verses and citing entries; the ⌃ button folds it back. Pressing Search on a reference such as John 3:16, or tapping a reference in the Insight panel, opens it straight away.

Type a Bible reference in **New search**: a book ("Ruth"), a chapter ("Genesis 22", "Ps 23") or a verse ("John 3:16", "1 Sam 17:4-7", "Jude 9"). Full names and common abbreviations both work. The app lists every Insight entry that cites it, with the passage and the reference highlighted, the entries citing it most first.

- **Pick a chapter or verse to narrow the list:** the buttons show how many citations each one has.
- **Tap an entry** to open it as a new tree, with the Insight panel scrolled to the cited paragraph.
- **Tap a reference chip** (for example "Ru 1:8") in the Insight panel to search that reference.
- **Names that are also books** (Ruth, Job, Daniel) show the Bible results above the people and entries with that name.

The citation list is built on your device from your own Insight volumes the first time you search a reference. It takes about a second and nothing is uploaded.

## Family as a family tree

Tapping a person's **Family** dot opens everyone in it at once, drawn as a family tree with straight lines: one generation per row. Parents are on the row above, joined to the person by a bar, and brothers and sisters hang from the same bar beside them. Grandparents are above their own child, and ancestors higher still. Wives and husbands sit on a line to the right, and each mother's children sit together on the row below, right under her. Each family keeps to its own block, so lines never cross from one generation or family into another: a brother's or sister's children sit under that brother or sister, the person's children whose mother isn't recorded sit under the person, and each wife's children sit under that wife. Grandchildren are under their own parent, nephews and nieces are under their mother or father, and dashed lines mark relatives whose exact link isn't known. **Growing the tree:** tap any relative to follow the tree further. Tap a child or grandchild and their children appear on the row below, each under their mother when she's known. The mother is added beside them on their marriage line. Tap a parent or grandparent and their parents appear on the row above, and tap a wife and her parents appear above her. Keep tapping to follow a line as far as the built-in list goes, for example David › Solomon › Rehoboam › Abijah › Asa, or David › Jesse › Obed › Boaz and Ruth.

**While the family tree is open** the rest of your tree steps out of sight, and the dashed “also mentioned” lines are left off. Tap **Close family tree** on any card in the tree (or Close branch on the Family card) and everything comes back.

**Who is in the family (2.5):** the Family dot now includes every relative on record, not only the ones the person's own article names. The built-in list also reads the family statements in the other articles (“Asa was the son of Abijah”, “Naamah… wife of Solomon”) and adds about 100 links from them. A man's children are drawn under their mother when she is known; she is added to the tree as his wife if she wasn't there yet. Insight names only a few of Solomon's 700 wives and 300 concubines, so his tree shows Naamah (Rehoboam's mother) and no others.

## Cities on the map

Opening a **Places › Cities & towns** branch in the tree slides a map in from the right, traced from See the Good Land, and the cities shrink to small dots on their real locations, with their names beside them. The map is labeled with points of reference from the Good Land atlas: seas, rivers, regions, mountains, Jerusalem and the main towns. The map reaches in under the Insight panel; hide the panel (the arrow at its top) to see all of it. Tap anything outside that branch and the map slides away and the circles go back. **Hide the map** on the branch's card keeps a branch as a plain list. Cities the atlas can't place stay where they were in the tree.

## Good Land atlas

- **Settings → Load “See the Good Land” EPUB** reads your own copy of the map book. While it loads, the app rebuilds the book's maps as one real-world atlas: it traces the coastlines, seas and lakes, the Jordan and other rivers, and the road network from the maps, and puts every place at its latitude and longitude. This takes under a minute.
- **Good Land maps** on the home screen opens the atlas. Drag to move, pinch or scroll to zoom; more towns appear as you zoom in. Search finds any place in the map index.
- Tap a place to see its other names, which of the book's maps show it, and its Insight entries. **Open in Insight** starts a tree from it.
- Choose one of the book's maps in the list to see only its places. **Book map** then shows the original map underneath, lined up with the real world. Pictures without a grid (the temple drawings, the cross-section) are listed under **Pictures**.
- **Measure** (or **Start a trip here**), then tap towns in order. Each leg follows the roads traced from the maps and shows its distance in km and miles and a rough number of days on foot (about 30 km a day). A dashed leg means the maps show no road there, so it is a straight line. The distances come from real-world coordinates; on the David & Solomon roads map they match the printed scale bar to within half a percent.
- A dashed ring marks a place whose spot the maps only give as a grid square, so its position and distances are approximate.
- In a tree, places that are on the maps carry a small red pin, and their card has a **Map** button.

## Built-in list and corrections

The app ships with `reference.json`, a list that gives every Insight entry a category (person, place, peoples, things, time, teachings) and records family links between people. It holds labels and links only, no Insight text, so your own PDFs are still needed for the reading panel and for search.

If something is wrong, open the entry in the tree and press **Correct** on its card. You can change the category and the sub-branch (for example Teachings & topics › Qualities & conduct), set man or woman, change or remove a family link, or add a relative from the people the entry mentions. Corrections are saved on this device and take effect straight away: the entry moves to its new branch in the open tree, and saved trees are re-sorted when you open them. **Undo my corrections here** puts one entry back to the built-in list.

To send corrections in: **Settings → Corrections → Export corrections** saves a file named like `Insight Tree corrections 2026-12-04.itfix`. Send that file; the fixes get folded into the next version's built-in list. Your own corrections still sit on top after an update, so nothing you fixed is overwritten. **Import corrections** loads an `.itfix` file, for example to copy your fixes from the PC to the iPad.

### Timeline note

Topics such as Exile or Covenant run through many periods, so they are only placed on the timeline when their dates point to one event (the Deluge, for example). Before 2.0, a topic could show a misleading bar picked from scattered dates.

### What changed in the built-in list in 1.8

Every entry in the built-in list was checked against its Insight text:

- **Categories:** about 600 entries moved. Examples: abstract topics that had been filed as things (Death, Soul, Fast), body parts and diseases, Bible books, false gods (Dagon, Molech, Baal), places filed as people (Mary Magdalene was listed as a place), and Jerusalem's gates and towers, which are now places.
- **Sub-branches:** every entry now has a fixed sub-branch. New ones: People › God, Christ & angels and Patriarchs & early families; Things › Nature, land & sky and Body & health; Teachings & topics › God, Christ & angels, Prophecy & the Kingdom, and Bible books & writing; Peoples › Israelite families & clans and Home towns & designations.
- **Family links:** each link was tested for wording in the text that supports it. Wrong pairings were removed or fixed, for example the Herod family, Hezron, Micah's son Abdon, Uriel's daughter Maacah, and grandchildren that had been listed as children. Links to anything that isn't a person (a tribe or a land) were removed.

## Updates

Settings › **Check for updates** compares your version with the one on GitHub and switches to the newer one. If the app ever seems stuck on an old version, **Reload app files** downloads it again; your imported books, trees and corrections are kept.

## Good to know

- People and places are detected automatically from the Insight text, so a few connections will be noise and a few entries may be typed wrong.
- Your Insight data and saved trees live in the browser's local storage on this PC.
- Keep the source PDFs, the Good Land EPUB and any exported data to yourself, and don't host them online. The jw.org Terms of Use don't allow redistributing their content.

## Credits

PDF reading uses [pdf.js](https://mozilla.github.io/pdf.js/) (Apache 2.0, license in `vendor/PDFJS-LICENSE`).
