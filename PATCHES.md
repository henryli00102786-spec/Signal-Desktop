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
- `ts/artist/artistStrings.std.ts` — D2 zh-CN UI strings (hardcoded; i18n debt).
- `ts/artist/mentionFill.std.ts` — D2 mention tokenize/verify/reassemble (U+FFFC <-> private-use tokens).
- `ts/artist/sendGuard.std.ts` — D2 禁发中文 predicate.
- `ts/artist/punctuation.std.ts` — D2 punctuation stripping (display + token-preserving fill).
- `ts/artist/previewState.std.ts` — D2 preview state machine (no send transition by construction).
- `ts/artist/artistTranslationStore.dom.ts` — D2 render cache + in-flight dedupe + cache-lookup batching + concurrency cap 4.
- `ts/artist/TranslationPreviewBar.dom.tsx` — D2 composer preview bar (streaming, Tab/button fill, guard warning).
- `ts/artist/ArtistTranslationBlock.dom.tsx` — D2 incoming translation block + voice transcription block.
- `ts/artist/conversationKey.preload.ts` — D2 Desktop conversationId -> Artist conversationKey resolver.
- `ts/artist/scrollToBottomLogic.std.ts` — scrollfix pure logic: visibility threshold (400px / 1.5 viewports), appended-message counting, badge transitions/text.
- `ts/artist/ScrollToBottomButton.dom.tsx` — scrollfix WhatsApp-style circular button (down-chevron, top-edge count pill); presentation only, Timeline owns scroll state.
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
| T11 | `ts/components/CompositionArea.dom.tsx` | D2 (implemented): Artist setting load/subscribe hooks after `inputApiRef`; preview bar rendered between row-column and input row (hidden in view-once); 400ms debounce inside the bar; fill via `inputApiRef.setContents(text, convertDraftBodyRangesIntoHydrated(ranges), true)` + focus (never sends); 禁发中文 guard at the top of `handleSubmit` returns false with draft/quote/attachments/edit intact and sets the bar warning; preview placeholder + `onTabFillRequest` passed to CompositionInput; edit-mode preview enabled per decision D-4. Rebase check: guard must stay before both send branches and must not clear composer state. | High: composer churn (fun picker, formatting, recording states). |
| T12 | `ts/components/CompositionInput.dom.tsx` | D2 (implemented): optional `onTabFillRequest?: () => boolean` prop; `onTab` calls it after emoji/mention completion checks and returns false when a fill happened. No Quill util changes. Rebase check: Tab must still complete emoji/mentions first. | High: Quill keyboard bindings. |
| T13 | `ts/components/conversation/Message.dom.tsx` | D2 (implemented): `#renderArtistVoice()` after `#renderAttachment()`, `#renderArtistTranslation()` after `#renderUndownloadableTextAttachment()`; both gate on managed + incoming + not deleted/tap-to-view and delegate to `ts/artist/ArtistTranslationBlock.dom.tsx` (emoji-only/spoiler/long-text gates inside the block). FRAGILITY: translation/voice blocks grow the row after async resolution; the block renders its loading/button state immediately and the fork-local cache makes re-mounts synchronous, but first translation on a fast scroll can still cause a one-frame row-height adjustment. Rebase check: keep blocks inside `#renderContents` flow (not absolutely positioned) so upstream row measurement observes them. | High: virtualized timeline + message rendering. |
| T14 | `app/artist/artistIpc.main.ts` + `app/main.main.ts` (registerArtistIpc call) | D2 (implemented): `artist:voice-transcribe-by-message` IPC; main resolves the message via `sql.sqlRead('getMessageById')`, picks the first downloaded audio attachment, decrypts v2 attachments with `readAndDecryptDataFromDisk` (`getAttachmentsPath` + `isPathInside` guard), reads legacy v1 plaintext directly, caps raw audio at 12MB, base64-forwards `voice-transcribe` to Artist. Renderer never reads fs. No schema change; `ts/types/Attachment.std.ts` untouched. Rebase check: attachment crypto/path helpers (`readAndDecryptDataFromDisk`, `getAttachmentsPath`) still exist with the same semantics. | Medium: attachment storage/crypto refactors. |
| T17 | `ts/window.d.ts` | D2: `window.ArtistSignal` widened from the D1 minimal shape to `ArtistSignalWindowApi` (bridge + settings cache) so composer/message code can call the bridge type-safely. | Low. |
| T18 | `ts/components/conversation/Timeline.dom.tsx` | Scrollfix (user E2E 2026-12-14): Artist scroll-to-bottom button. State `artistScrollButtonVisible`/`artistNewMessageCount`; `#updateArtistScrollButton()` derives visibility from `getScrollBottom` (change-guarded setState) and runs on scroll, mount, resize, and after snapshot scroll adjustments in `componentDidUpdate` (covers T13 row-height changes); badge counts messages appended while scrolled away (`countAppendedMessages`), resets at bottom/conversation switch; click interrupts scroller lock then scrolls straight to latest (`#scrollToBottom` when `haveNewest`, else `loadNewestMessages`). Managed mode renders the Artist button in place of the stock UNREAD_MESSAGES `ScrollDownButton` inside the stock `.module-timeline__scrolldown-buttons` container (mentions button and all unmanaged rendering unchanged; stock two-step unread-indicator click behavior remains for unmanaged). Rebase check: keep visibility scroll-derived (never from message counts alone); keep the Artist button inside the stock container so positioning/z-index stay upstream-owned; if upstream renames `#onScroll`/`#scrollDown`/`getScrollBottom`, re-point the three call sites. | Medium: timeline scroll/virtualization churn; hooks are additive and state is Artist-namespaced. |
| T11a | `ts/artist/TranslationPreviewBar.dom.tsx` (Artist file, no upstream change) | Scrollfix bundle (user E2E 2026-12-14): preview label is plain `译文预览：<text>`; engine/model name no longer rendered (streaming meta shows only `翻译中…`). 使用译文 button and `翻译失败，请重试` error state unchanged; preview state machine still records engine internally. | Low (Artist-owned file). |
| T15 | About/settings UI | Rebrand About in Chinese with AGPL attribution/source/trademark disclaimer; notification settings note “通知由 Artist 统一管理” per D-3 default. | Low/medium. |
| T16 | Build/release scripts + GitHub Actions | Component zip (`--dir` output), manifest, source archive via `git archive`, SHA256SUMS, monthly rebase workflow extending D0. | Medium. |

## Monthly rebase checklist

1. Fetch upstream stable tag; create `artist/v<upstream>-<n>` branch.
2. Rebase Artist commits in order: identity (T1/T2/T4), main bridge (T3/T5/T10), preload/reporters (T6/T7/T8/T9), D2 UI (T11/T12/T13/T14), timeline scroll button (T18), About/build (T15/T16).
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
- Message timeline virtualization: translation blocks must not break row measurement or cause scroll jumps. D2 mitigation: blocks render in-flow with an immediate loading/button state and a fork-local cache; residual risk is a one-frame height adjustment on first translation during fast scroll (T13).
- Preview stream races: deltas are filtered by streamId (suffix match tolerates Artist-side stream namespacing); a settings push mid-stream re-schedules the preview via the debounce effect. Fill is refused unless the completed stream's source draft still equals the current draft.
- Settings liveness: composer and message blocks subscribe to `ArtistSettingsCache` (D2 listener support); a settings-changed push must reach `set()` for components to update without restart.
- Unread stats: use upstream count modes; do not invent a second unread definition.
