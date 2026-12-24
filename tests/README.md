# Selection regression tests

Run with Node.js 18 or newer; no package installation is required.

```sh
node --check General/html2md.user.js
node --test tests/selection.test.cjs
```

The suite runs the userscript's actual registered event handlers in separate VM contexts with a small DOM, deterministic clock and queued frame messages. It checks the highlight label and the exact element passed to conversion (the rendering and conversion boundary is stubbed). It covers click and Enter confirmation, nested and non-first-child reversal, intentional pointer movement vs. small jitter, keyboard and Z navigation, pixel bursts and discrete line/page wheel events, DOM reparenting/removal, session resets, iframe ownership/stop/result messages and open shadow roots.

To verify that a regression is caught on another revision, set `USERSCRIPT_PATH` to an absolute path to that revision's userscript and run the same command.

# Export tests in a real browser

```sh
PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core node --test tests/export.browser.test.cjs
```

Shadow DOM, slots, iframes, Trusted Types and the Markdown converter cannot be stubbed usefully, so this suite loads the unmodified userscript into Chromium (or Firefox, with `BROWSER=firefox`) and uses real mouse and keyboard input. It skips itself when `playwright-core` is not found. Set `BROWSER_PATH` if the installed browser is not the build that Playwright version expects.

## Real-browser verification

Use a branch build in your userscript manager and verify the following in Chromium and Firefox, ideally with both a conventional mouse wheel and a trackpad. The selection suite does not execute a real browser, and neither suite covers a userscript manager or a physical wheel or touchpad.

1. Hover the second of several sibling content blocks. Wheel up until the parent is highlighted. Click without moving the pointer out of the original child; verify Markdown contains **all** the parent's content, including the other siblings. Repeat with Enter and with slight mouse jitter before clicking.
2. Expand several levels then reverse one at a time. Verify the highlight returns to the exact previous child, even when it is not the first child. Move the pointer intentionally to a different branch and verify old wheel history is not reused.
3. With a touchpad, verify one swipe (including a fast one) moves only one level. Pause at least 150 ms, then repeat; reverse direction immediately and verify another step. With a conventional mouse wheel, turn it several clicks quickly and verify one level per click.
4. Exercise ArrowUp/Down/Left/Right, Z and Shift+Z, then confirm with both click and Enter. Verify no JavaScript errors or unwanted page scrolling.
5. In a dynamic page, move the previously selected child to another parent while its old parent is highlighted. Wheel down; verify the selected child belongs to the highlighted parent, not the new location. If the selected element is deleted before click, verify no unrelated content is converted.
6. In a page with two iframes (including cross-origin frames), wheel-expand inside one and quickly move to another, then back. Only the active frame should retain the highlight and its traversal. Click to convert inside the frame and verify the top-page preview contains the full highlighted content. Escape inside a frame must cancel everywhere.
7. Repeat expand, reverse, keyboard and confirmation tests inside an open shadow root.
8. Cancel and re-enter selection immediately after wheel input, then select another target. The first gesture and history should be fresh.

The userscript is still a single vendored deliverable; the test-only files do not introduce runtime dependencies.
