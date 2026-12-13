# Artist Signal fork patches

Base: Signal Desktop stable `v8.38.0` for D1. Monthly rebase moves this file forward; do not edit upstream behavior outside the enumerated touch points without adding a row here.

## New files (Artist-owned)

- `app/artist/instanceArgs.main.ts` — parse `--artist-*` args; managed-mode detection.
- `app/artist/pipeClient.main.ts` — NDJSON named-pipe client, nonce hello, request/response/event plumbing.
- `app/artist/artistMain.main.ts` — main-process lifecycle bridge and window/lock/focus behavior.
- `app/artist/artistIpc.main.ts` — renderer IPC registration for Artist bridge calls.
- `ts/artist/artistBridge.preload.ts` — preload API exposed to renderer Artist code.
- `ts/artist/artistReporter.preload.ts` — conversation/unread/notification reporters.
- `ts/artist/artistSettings.preload.ts` — effective-setting cache and display CSS variables.
- `ts/artist/artistIntegration.preload.ts` — managed-mode detection from RendererConfig.argv, bridge/settings wiring, redux conversation + linked reporters.
- `ARTIST-NOTICE.txt` — rebrand + AGPL attribution/trademark disclaimer (copied into component payload by the workflow).
- `ts/test-electron/artist/*` — fork-side tests for args, pipe framing, reporters, mention-safe fill, guard.

## Touch points

| ID | Upstream file | D1/D2 change | Conflict risk |
|---|---|---|---|
| T1 | `package.json` | name `artist-signal`, productName `Artist Signal`, appId `com.multichat.artist-signal`, Artist icon, remove publish, `nsis.deleteAppDataOnUninstall=false`; keep upstream version string verbatim. | Medium: release scripts/version parsing. |
| T2 | `app/user_config.main.ts` | Before storage/profile resolution, if managed args present, `app.setPath('userData', artistUserData)`. Must run before single-instance lock. | High: startup ordering. |
| T3 | `app/main.main.ts` | Import Artist main bridge; in managed mode skip `sgnl://` registration; route `signalcaptcha://` through Artist forwarding only after coexistence check; suppress badge/tray/updater; window title suffix; close hides. | High: large file, startup/protocol/badge areas churn. |
| T4 | `app/startup_config.main.ts` | AUMID literal `com.multichat.artist-signal` in managed mode. | Low. |
| T5 | `ts/updater/index.main.ts` / config generation | Managed mode treats updater as disabled; keep packaged expiration, respect remote shortening. | Medium: expiration semantics. |
| T6 | `ts/windows/main/start.preload.ts` | Expose Artist bridge alongside existing debug/start APIs; no Node leakage beyond bridge methods. | Medium. |
| T7 | `ts/windows/main/start.preload.ts` + `ts/artist/artistIntegration.preload.ts` | D1: integration subscribes to the redux store, reads `getSelectedConversationId`, dedupes via ArtistReporter, emits conversation-changed/cleared + linked state. No nav duck changes. | Medium. |
| T8 | `ts/ConversationController.preload.ts` | After unread stats update, reporter emits `{count, notifiableCount}`; managed mode skips `window.IPC.setBadgeCount`. | Medium: unread modes. |
| T9 | `ts/services/notifications.dom.ts` | Managed mode suppresses OS toasts/sounds/drawAttention; emits notification event to Artist instead. | Medium. |
| T10 | `app/main.main.ts` notification IPC handlers | Managed mode no-ops Windows notification show/clear; Artist posts unified notifications and routes clicks to focus. | Medium. |
| T11 | `ts/components/CompositionArea.dom.tsx` | D2: insert preview bar between row-column and input row; 400ms debounce; Tab fill via InputApi; send guard in `handleSubmit`; edit-mode preview per decision D-4. | High: composer churn. |
| T12 | `ts/components/CompositionInput.dom.tsx` / `ts/quill/util.dom.ts` | D2: expose minimal fill helpers if needed; mention-safe tokenization around U+FFFC ranges; never drop mentions. | High: Quill ranges. |
| T13 | `ts/components/conversation/Message.dom.tsx` | D2: render translation block after text; voice transcript block after audio attachment; spoiler/emoji/long-text gates. | High: virtualized timeline + message rendering. |
| T14 | `ts/types/Attachment.std.ts`, `app/attachments.node.ts`, `ts/sql/Server.node.ts` consumers | D2 voice: fork main resolves downloaded audio via `getAbsoluteAttachmentPath` + message lookup; no schema change. | Medium. |
| T15 | About/settings UI | Rebrand About in Chinese with AGPL attribution/source/trademark disclaimer; notification settings note “通知由 Artist 统一管理” per D-3 default. | Low/medium. |
| T16 | Build/release scripts + GitHub Actions | Component zip (`--dir` output), manifest, source archive via `git archive`, SHA256SUMS, monthly rebase workflow extending D0. | Medium. |

## Monthly rebase checklist

1. Fetch upstream stable tag; create `artist/v<upstream>-<n>` branch.
2. Rebase Artist commits in order: identity (T1/T2/T4), main bridge (T3/T5/T10), preload/reporters (T6/T7/T8/T9), D2 UI (T11/T12/T13/T14), About/build (T15/T16).
3. Resolve conflicts by preserving upstream behavior first, then re-applying the smallest Artist hook. If a hook moved, update this table in the same commit.
4. Run fork tests: args, pipe hello/framing, reporter dedupe, mention-safe fill, guard regex, settings cache.
5. Build component on Windows runner; verify manifest expiration >=45 days; publish candidate only after Artist Windows smoke.
6. Publish AGPL Corresponding Source for the exact build: public fork tag + source archive + SHA256SUMS + manifest `sourceUrl`.
7. T-14: warn user if installed component expires within 14 days and no newer candidate is promoted. T-3: persistent Artist banner.

## Conflict-prone areas

- Startup ordering: userData must be set before single-instance lock and before DB open.
- Protocol registration: upstream registers when not default client; managed fork must not steal `sgnl://`.
- Composer submit path: guard must return false without clearing draft, quote, attachments, or edit state.
- Mention ranges: translation fill must verify every U+FFFC token exactly once in ascending order; on failure disable fill with hint.
- Message timeline virtualization: translation blocks must not break row measurement or cause scroll jumps.
- Unread stats: use upstream count modes; do not invent a second unread definition.
