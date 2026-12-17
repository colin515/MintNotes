# MintNotes

MintNotes is a local task and PR review organizer for Linux Mint Cinnamon. It stores your notes, recurring tasks, linked steps, subtasks, and pasted reviews in SQLite. The app runs offline. Review parsing, code highlighting, Markdown rendering, and full-text search all run on your machine.

## Install on Linux Mint 22.x (amd64)

Download the `.deb` from the [latest release](https://github.com/colin515/MintNotes/releases/latest). Double-click it in Files and select **Install Package**, or run `sudo apt install ./<file>.deb` in the download folder, substituting the actual filename.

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
npm install
npm run tauri dev
```

Run the commands in the repository root. The desktop development command starts Vite and the Rust backend together. A standalone browser has no database bridge. Initial dependency installation and packaging require internet access.

## Verify and package

```sh
npm ci
npm test
npx tsc --noEmit
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
cargo check --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

The last command builds both packages for your system architecture. Keep the checked-in lockfiles to use compatible Tauri versions. Use the standard build permission mask (`umask 022`) if AppImage reports inaccessible files. For a linuxdeploy strip error, retry with `NO_STRIP=true npm run tauri build`.

- Debian package — `src-tauri/target/release/bundle/deb/*.deb`
- AppImage — `src-tauri/target/release/bundle/appimage/*.AppImage`

Build on the oldest Linux release you plan to support. System library versions on a newer distribution may prevent binaries from running on earlier releases.

## Working with tasks

- **General** shows active tasks and due routines. When you complete a routine, its final checklist is saved in Recurring Log. The next occurrence appears in Upcoming. Choose **Do now** to bring it forward.
- **Coding** offers a stage list and a horizontal Ladder. Drag between stages, or drop onto the merge target to archive. Move a card back to record an optional reason.
- Drop a card on the middle of another to append a chain. Use the upper or lower edge to reorder peers. Expand a chain to reorder individual steps with the grip. Drag a step out to unlink it. Complete the head to unlock the next step.
- Open details with the right chevron. Double-click a title to edit. Paste a list into the subtask input to split it. Right-click a task for additional actions.
- In PR Review, paste a single GitHub comment or a whole review. The parser recognizes a file path followed by a Line or Lines heading. Check the preview, select a round, and import. The deduplication key combines path, line range, and the first 120 normalized characters of the body or suggestion. Review the proposed split before copying code. The parser uses text patterns and cannot infer every GitHub layout.
- Search in **Archive** for a file, reviewer, snippet, or note. The command palette also searches open tasks and upcoming routines.

| Shortcut | Action |
| --- | --- |
| N | New task |
| I | Import review in an active Coding drawer |
| Ctrl+K | Search or run a command |
| Space | Cycle a focused subtask or comment |
| Ctrl+Z | Undo a change outside text editors |
| Esc | Close the topmost overlay |

## Data and recovery

The database is `~/.local/share/mintnotes/mintnotes.db`, or `$XDG_DATA_HOME/mintnotes/mintnotes.db` when set. SQLite uses WAL and foreign keys. The adjacent `backups/` directory holds up to ten daily `mintnotes-YYYY-MM-DD.json` files, created on startup. Treat these plain-text backups as private.

**Settings → Data & Backups** exports schema version 1 JSON or a readable Markdown summary. Use JSON for a full restore. The preview validates the backup before import. Merge keeps local records and applies incoming records with matching IDs. Replace loads the backup as the entire dataset. Both restore preferences, save a separate pre-import safety copy, and rebuild the FTS5 index. The daily backup marker is local to the current installation. If a merge would create conflicting chains or review rounds, it rolls back.

Undo history covers up to 30 changes in the current session. Import and permanent deletion clear it. Restoring a recurring snapshot as an active task reopens it independently of its ongoing schedule.

## License

MIT. See [LICENSE](LICENSE).
