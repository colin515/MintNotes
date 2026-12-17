# MintNotes 1.2.0 gallery

Screenshots of the MintNotes React workspace at 1440 × 900. Playwright uses a local fixture for the desktop database and clipboard, including realistic Coding tickets and review rounds. The installer uses the native Tauri backend.

## Coding

| Dark                                                                                                | Light                                                                       |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| ![Coding workspace in dark mode](01-coding-3pane-dark.png)                                          | ![Coding workspace in light mode](02-coding-3pane-light.png)                |
| **Ready for Merge with a late comment**                                                             | **Board and completed review queue**                                        |
| ![Ready for Merge with new comments and Resolve & Next](03-coding-ready-for-merge-late-comment.png) | ![Three-column board with an all-resolved banner](04-coding-board-view.png) |

## General

| Dark                                                         | Light                                                          |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| ![General tasks and notes in dark mode](05-general-dark.png) | ![General tasks and notes in light mode](06-general-light.png) |

## Smart Paste and Tips

| PR comment preview                                                                                       | Jira story preview                                                                    |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| ![Smart Paste classifying new, already imported, and edited comments](07-smart-paste-comment-dedupe.png) | ![Automatically filled English and German Jira fields](08-jira-auto-fill-preview.png) |
| **Tips in dark mode**                                                                                    | **Tips in light mode**                                                                |
| ![Tips with source links and repeat counts in dark mode](09-tips-dark.png)                               | ![Tips with source links and repeat counts in light mode](10-tips-light.png)          |

## Upcoming, Trash and reminders

| Upcoming list                                                           | Upcoming calendar                                                                                     |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| ![Upcoming dates and recurring tasks](11-upcoming-list.png)             | ![Month calendar and selected-day agenda](12-upcoming-calendar.png)                                   |
| **Trash and local screenshot**                                          | **Floating reminder**                                                                                 |
| ![Trashed task with a pasted screenshot](13-trash-and-pasted-image.png) | ![Floating reminder with a countdown, Done, Snooze, Open, and Dismiss](14-notification-60s-popup.png) |

## Search, Quick Actions and Settings

| Search                                                                                                   | Quick Actions                                                                                               |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| ![Search with German-aware snippets and filters](15-search-ctrl-k.png)                                   | ![Context-aware Quick Actions](16-quick-actions-ctrl-space.png)                                             |
| **Settings**                                                                                             | **Custom Page builder**                                                                                     |
| ![Themes, notifications, shortcuts, AI integration, backups, and Custom Pages settings](17-settings.png) | ![Live Custom Page preview with an installed page in the sidebar](18-custom-page-builder-and-live-page.png) |

| AI Agent                                                  |
| --------------------------------------------------------- |
| ![AI Agent action and diff review](19-ai-agent-modal.png) |

## Regenerate

```sh
npm ci
npx playwright install chromium
npm run screenshots
```
