# MintNotes

MintNotes is a local task and PR review organizer for Linux Mint Cinnamon. General is for everyday tasks and routines. Coding tracks XIVY tickets and review comments. Tasks, notes, tips, local images, and workspace settings stay on your machine.

[Browse the screenshot gallery](docs/screenshots/README.md).

## Install on Linux Mint 22.x (amd64)

Download the `.deb` from the [latest release](https://github.com/colin515/MintNotes/releases/latest). Double-click it in Files and select **Install Package**, or run `sudo apt install ./<file>.deb` in the download folder, substituting the actual filename.

**Updating an existing installation** — Close MintNotes and install the newer `.deb` over the existing `mint-notes` package. No uninstall or manual data transfer is needed. Reopen MintNotes as the same Linux user. It keeps your database, local attachments, and backups in `~/.local/share/mintnotes/` (or `$XDG_DATA_HOME/mintnotes/`). Before upgrading the database schema, MintNotes saves a `mintnotes-pre-upgrade-*.json` copy under **Settings → Data & Backups**. If the backup fails, migration stops with the existing database intact.

For a public repository, install the latest release in one command with curl and Python 3.

```sh
curl -fL "$(curl -fsSL https://api.github.com/repos/colin515/MintNotes/releases/latest | python3 -c 'import json,sys; print(next(a["browser_download_url"] for a in json.load(sys.stdin)["assets"] if a["name"].endswith("_amd64.deb")))')" -o MintNotes.deb && sudo apt install ./MintNotes.deb
```

For a private repository, sign in with `gh auth login` first.

```sh
gh release download -R colin515/MintNotes -p '*_amd64.deb' -O MintNotes.deb --clobber && sudo apt install ./MintNotes.deb
```

Pushing a `v*` tag publishes a release. **Actions → Linux Mint installer → Run workflow** builds a downloadable artifact without publishing. Unzip the artifact before installing.

## Build on Linux Mint or Ubuntu

Use a recent Linux Mint or Ubuntu release with WebKitGTK 4.1, [Node.js LTS](https://nodejs.org/) (Node 24 recommended), npm, and stable Rust installed through [Rustup](https://rustup.rs/). Install the native build dependencies first.

```sh
sudo apt-get update
sudo apt-get install -y build-essential curl pkg-config libwebkit2gtk-4.1-dev \
  libgtk-3-dev librsvg2-dev libssl-dev libayatana-appindicator3-dev gstreamer1.0-plugins-base patchelf
rustup default stable
npm ci
npm run tauri dev
```

Run the commands in the repository root. The desktop development command starts Vite and the Rust backend together. A standalone browser has no database bridge. Initial dependency installation and packaging require internet access.

## Verify and package

```sh
npm ci
npx tsc --noEmit
npm test
npm run build
cargo check --locked --manifest-path src-tauri/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
npm run tauri build -- --bundles deb
```

The amd64 package is written under `src-tauri/target/release/bundle/deb/`. Build on Ubuntu 24.04 for Linux Mint 22.x compatibility. SQLite is bundled by rusqlite. Tauri adds the GTK, WebKitGTK, and tray runtime dependencies to the package metadata.

To publish version 1.2.0, merge the release changes into `main` and run the following from a clean checkout. Keep the version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml` aligned with the tag.

```sh
git switch main
git pull --ff-only origin main
git tag -a v1.2.0 -m "MintNotes 1.2.0"
git push origin v1.2.0
gh run list --workflow release.yml --limit 5
gh release download v1.2.0 -p 'MintNotes_1.2.0_amd64.deb'
sudo apt install ./MintNotes_1.2.0_amd64.deb
```

Quit MintNotes from its tray menu before upgrading. The **Linux Mint installer** workflow also supports a manual run that produces an installer artifact without publishing a release.

## Daily workflow

- In **General**, press **N**, enter a title, and press **Enter**. Open **Schedule & notes** to add a deadline, recurrence, or notes. Selecting an item opens its checklist and notes alongside the list.
- In **Coding**, enter the XIVY number and title in the quick-add bar and press **Enter**. New tickets start in **Open**. Use the **Open** filter to see tickets you haven’t started, and change the stage to **Working** when you begin. **Board** shows the same stages side by side.
- On the GitHub PR conversation page, press **Ctrl+A**, then **Ctrl+C**. Open the Coding ticket and select **Smart Paste** or press **Ctrl+Shift+V**. Confirm the target and preview, then import. The preview groups new, previously imported, and edited comments, and lets you review reusable tips before saving.
- Select **Resolve & Next** to resolve the highlighted comment and advance. Use **J/K** or the arrow keys to move and **Space** to resolve. The same controls work in Working, Review, and Ready for Merge. When the queue is clear, use the completion banner to return to GitHub or move the ticket to Review.
- Smart Paste also reads English and German Jira stories, including descriptions, acceptance criteria, links, attachment metadata, subtasks, and activity. Choose which detected groups turn into subtasks. Edit detected fields or open **Original paste** to recover text the parser could not place.
- **Settings → Task details → Show advanced task details** reveals extra Jira fields, priorities, repository fields, and dependency controls. **Upcoming → Calendar** shows recurring occurrences and lets you create a task on a date. Paste a screenshot into a selected task’s Notes or a focused review comment to attach it locally.
- **Settings → Notifications** controls reminder lead time, the date-only digest, the floating reminder duration, and tray behavior. Use **Send Test Notification** to check both the desktop notification and the floating reminder. **Settings → Shortcuts** shows whether the global Quick Capture binding registered on your desktop.
- Tips keep their original date and source ticket. Deleted tasks, notes, and tips can be restored from **Trash** for 30 days. MintNotes purges expired items at startup.

### Search and Quick Actions

| Shortcut       | Action                                                      |
| -------------- | ----------------------------------------------------------- |
| Ctrl+K         | Search workspace content with matching snippets and filters |
| Ctrl+Space     | Run a context-aware Quick Action                            |
| Ctrl+Shift+V   | Smart Paste into the current ticket                         |
| Ctrl+Alt+Space | Open the global Quick Capture window when supported         |
| N              | Create a task                                               |
| J / K or ↑ / ↓ | Move through open comments                                  |
| Space          | Toggle the focused comment                                  |
| Ctrl+Z         | Undo a workspace change outside text editors                |

Search covers tasks, comments, Jira fields, tips, archived items, and Custom Pages. It supports German spelling variants and small typos. Try `in:coding has:comment validation`, `in:tips acceptance`, or `in:trash`. Other filters include `in:general`, `in:archive`, `prio:`, `status:`, `has:subtask`, `due:today`, `due:overdue`, and `is:recurring`.

**AI Agent Integration** is off by default. Enable it in Settings to copy workspace context or review and apply a versioned JSON action batch. **Custom Pages** in Settings can install a self-contained HTML page with a live preview, local storage, and optional read-only access to tasks and tips.

## Data and recovery

The database is `~/.local/share/mintnotes/mintnotes.db`, or `$XDG_DATA_HOME/mintnotes/mintnotes.db` when set. SQLite uses WAL and foreign keys. Database migrations run on startup. Version 1 JSON backups remain importable. The reminder log stays on this installation. The adjacent `backups/` directory holds up to ten daily `mintnotes-YYYY-MM-DD.json` files, created on startup. Treat these plain-text backups as private.

**Settings → Data & Backups** exports schema version 1 JSON or a readable Markdown summary. Use JSON to restore tasks, comments, tips, locally pasted images, and Custom Pages with their page storage. The preview validates the backup before import. Merge keeps local records and applies incoming records with matching IDs. Replace loads the backup as the entire dataset. Both restore preferences, save a separate pre-import safety copy, and rebuild the FTS5 index. The daily backup marker is local to the current installation. If a merge would create conflicting chains or review rounds, it rolls back.

Undo history covers up to 30 changes in the current session. Import and permanent deletion clear it. Restoring a recurring snapshot as an active task reopens it independently of its ongoing schedule.

## License

MIT. See [LICENSE](LICENSE).
