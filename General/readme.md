# Easy Web Page to Markdown

"Easy Web Page to Markdown" is a user script that allows you to convert selected HTML from any web page into Markdown format. This is particularly useful for developers, content creators, or anyone who frequently needs to convert HTML content to Markdown.

## Features

- **Selection Tool**: Simply use your mouse to select the HTML element you wish to convert. Selection works inside iframes and inside shadow DOM (web components), and is drawn as an overlay so page styling cannot hide it.
![Selection Tool](Clip_2024-02-08_15-13-03.png)
- **Markdown Preview**: After conversion, a modal will appear displaying the Markdown equivalent of your selected HTML. It also provides a live preview of the Markdown rendering.
- **Copy to Clipboard**: With just a click, you can copy the converted Markdown to your clipboard.
- **Download as Markdown File**: You can also download the converted Markdown as a .md file.
![Convert Result](Clip_2024-02-08_15-14-33.png)

## Usage

1. Install a user script manager, such as Tampermonkey or Greasemonkey.
2. Add this script to your user script manager.
3. On any webpage, press `Ctrl + M` or open the function from the script manager's menu to start selecting HTML elements.
4. During selection, follow the guide to select elements using the mouse wheel or arrow keys. Click or press `Enter` to convert **the element shown by the highlight**, or `Esc` to cancel.
   - Wheel up expands to the parent. Wheel down reverses that expansion to the same child; without a valid history, it follows the branch under the pointer.
   - Small pointer movements (up to 6 CSS pixels from the last navigation position) preserve the adjusted selection. Move farther to select a new element.
   - One click of a mouse wheel moves one level, however fast you turn it. One touchpad swipe moves one level; pause for about 150 ms before the next, or reverse direction to contract. A smooth-scrolling (high-resolution) mouse wheel behaves like a touchpad.
   - If a transparent overlay, sticky header or full-page shield sits on top of what you want, press `Z` to dig down through the stacked layers under the cursor (`Shift+Z` to come back up). The label on the highlight shows what is currently selected.
   - Web components are converted as they appear on the page, including content placed into their slots. Components that keep their internals closed to scripts can only give up the content passed into them.
   - Selecting something that surrounds an iframe includes the iframe's content when the page is allowed to read it, which normally means the same site. Otherwise a message says how many frames were left out, or had not finished loading. Frames the page hides are skipped.
   - If the selected element has nothing to convert, a message says so and you stay in selection mode.
   - Content inside an iframe can be selected directly: hover into the frame and the highlight follows. The preview always opens in the main page.
5. After selection, you can edit the converted Markdown code on the left, with a preview available on the right.
6. You can either copy the Markdown to your clipboard, download it as a .md file, or configure the code to import it into Obsidian (using [Obsidian Advanced URI](https://vinzent03.github.io/obsidian-advanced-uri/installing)).

## Notes

- The conversion libraries (Turndown 7.2.4, turndown-plugin-gfm 1.0.7, marked 12.0.0) are vendored into the script itself. There is no `@require` and no `@resource`, so nothing is fetched at install time or at run time and no upstream change can alter what the script does after you have reviewed it. Each vendored block records its version, source URL and SHA-256 so it can be checked against upstream. jQuery is not used at all.
- The libraries are still initialized lazily, on first use, so a page you never convert executes none of their code.
- Captcha frames (Cloudflare Turnstile, hCaptcha, reCAPTCHA) are excluded. Running a userscript inside a challenge frame can make the challenge fail.
