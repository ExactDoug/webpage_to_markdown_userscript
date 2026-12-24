# Plan and status

Where the project stands and what comes next. `CLAUDE.md` holds the architecture, constraints and
gotchas. GitHub Issues own the state of each item: this file refers to them by number and does not
repeat whether they are open.

*Last updated 2026-12-24.*

## Released

Every merge to `main` with a higher `@version` is a release: userscript managers update from there.

| Version | What it did | PR |
|---|---|---|
| 0.4.3 | Exports what the page shows: shadow DOM, slots, readable iframes. Explains empty results. Works under Trusted Types | #10 |
| 0.4.2 | Click exports the highlighted element. Reversible wheel selection, one level per wheel click or swipe | #9 |
| 0.4.1 | Download saves a file instead of opening a `blob:` tab | #6 |
| 0.4.0 | Turnstile crash fixed, libraries vendored, jQuery removed, selection rewritten | #5 |

No work is in progress and there is no active feature branch.

## Next

In suggested order. None of these blocks the others.

1. **#11: keep an expanded selection when the pointer moves a little.** Needs Doug's decision first.
   It is the most likely remaining cause of "it exported less than I highlighted".
2. **#12: touchpad check.** Needs real hardware. No code unless the check fails.
3. **#13: check the sender of cross-frame messages.** Hardening, low impact.

If a page still exports with content missing on v0.4.3, reopen #7 with its URL. No affected page was
ever attached to it.

## Known gaps

- **Not in the repo's tests:** the download fix from v0.4.1 (checked only by the earlier harness
  described in `CLAUDE.md`), frameset pages, and anything inside a real userscript manager.
- **No CI.** Both suites are run by hand.
- **Not built:** the opt-in diagnostic mode suggested in #7.
- **Accepted:** closed shadow roots cannot be read by any script. Frames positioned off screen are
  still exported, because they look the same as frames scrolled out of view inside a container.

## Decisions

| Date | Decision | Why |
|---|---|---|
| 2026-12-24 | One wheel click is one level, and one touchpad swipe is one level | Grouping all pixel-mode events made several quick wheel clicks count as one |
| 2026-12-24 | An empty result shows a message and stays in selection mode. It never picks another element by itself | The user chose that element. A silent substitute is the bug this work removed |
| 2026-12-24 | Unreadable frames are reported, not marked in the Markdown | The export should contain only page content |
| 2026-12-24 | The browser suite is in the repo and skips itself without Playwright | The simulated suite passed on code that failed in real browsers |
