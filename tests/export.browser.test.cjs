// Run: node --test tests/export.browser.test.cjs
// Exercises the unmodified userscript in a real browser, with real input, for
// what the VM suite has to stub: shadow DOM, slots, iframes and conversion.
// Needs playwright-core and a browser it can launch; skipped without them.
//   PLAYWRIGHT_CORE  path to a playwright-core package (default: resolve it)
//   BROWSER          chromium (default) or firefox
//   BROWSER_PATH     browser executable, if not the one Playwright expects
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { after, before, describe, test } = require('node:test');

const source = fs.readFileSync(process.env.USERSCRIPT_PATH ||
    path.join(__dirname, '..', 'General', 'html2md.user.js'), 'utf8');
const engine = process.env.BROWSER || 'chromium';

let playwright = null;
try { playwright = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch (e) { }

const shadow = (id, html) => `<script>document.getElementById('${id}')
    .attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(html)};</script>`;
const article = '<article id="art"><p id="p1">ALPHA</p><p id="p2">BRAVO</p></article>';

const pages = {
    '/mixed': `<div id="outer"><p id="lead">BEFORE</p>
        <content-panel id="host"><span slot="footer">FOOTER</span><i slot="nowhere">UNASSIGNED</i></content-panel>
        <p>AFTER</p></div>` +
        shadow('host', '<section><h2>TITLE</h2><p>MAIN</p><slot name="footer">FALLBACK</slot></section>'),
    '/text-slot': '<div id="outer"><p id="lead">BEFORE</p><text-panel id="host">ARTICLE</text-panel></div>' +
        shadow('host', '<div id="box" style="padding:24px"><slot></slot></div>'),
    '/slots': `<div id="outer"><p id="lead">BEFORE</p><x-outer id="host">
        <p slot="b">SECOND</p><p slot="a">FIRST-1</p><p slot="a">FIRST-2</p></x-outer></div>` +
        shadow('host', `<slot name="a"></slot><x-inner id="inner"><slot name="b"></slot></x-inner>
            <slot name="c"><p>DEFAULT</p></slot>`) +
        `<script>document.getElementById('host').shadowRoot.getElementById('inner')
            .attachShadow({ mode: 'open' }).innerHTML = '<p>INNER</p><slot></slot>';</script>`,
    '/form': `<form id="outer"><p id="lead">BEFORE</p><input id="text" value="old">
        <textarea id="area">old</textarea><input id="box" type="checkbox">
        <select id="sel"><option>one</option><option>two</option></select></form>
        <script>text.value = 'TYPED'; area.value = 'WRITTEN'; box.checked = true; sel.selectedIndex = 1;</script>`,
    '/frame': `<div id="outer"><p id="lead">BEFORE</p>
        <iframe src="/article" style="width:500px;height:150px"></iframe>
        <iframe src="/hidden" style="width:0;height:0;border:0"></iframe>
        <iframe src="http://localhost:PORT/hidden" style="width:500px;height:80px"></iframe><p>AFTER</p></div>`,
    '/hidden-frames': `<style>iframe{width:300px;height:80px}</style><div id="outer"><p id="lead">BEFORE</p>
        <iframe src="/hidden" style="visibility:hidden"></iframe><iframe src="/hidden" style="opacity:0"></iframe>
        <div style="visibility:hidden"><iframe src="/hidden"></iframe></div>
        <iframe src="http://localhost:PORT/hidden" style="visibility:hidden"></iframe>
        <iframe src="/article"></iframe></div>`,
    '/only-frame': `<div id="outer"><div id="lead" style="height:30px"></div>
        <iframe src="http://localhost:PORT/hidden"></iframe></div>`,
    '/loading': `<div id="outer"><p id="lead">BEFORE</p><iframe src="/stalled"></iframe>
        <iframe id="partial" src="/partial"></iframe><iframe></iframe></div>`,
    '/article': article,
    '/hidden': '<p>HIDDEN</p>',
    '/layer': `<div style="position:relative"><div id="under">${article}</div>
        <div id="shield" style="position:absolute;inset:0"></div></div>`,
    '/shadow-layer': '<x-card id="host"></x-card>' +
        shadow('host', `<div style="position:relative"><div id="under"><p id="deep">DEEP</p></div>
            <div id="shield" style="position:absolute;inset:0"></div></div>`),
    '/trusted-types': article,
    '/cells': '<table><tr><td id="lead"><p>ONE</p><p>TWO</p></td><td>THREE</td></tr></table>' +
        '<table><tr><td id="data">FOUR</td><td>FIVE</td></tr></table>'
};

let server, browser, base;
const skip = playwright ? false : 'playwright-core not found (set PLAYWRIGHT_CORE)';

describe('export in ' + engine, { skip, concurrency: 4 }, () => {
    before(async () => {
        server = http.createServer((req, res) => {
            // Never finish: one sends nothing at all, one stops half way.
            if (req.url === '/stalled') return;
            if (req.url === '/partial') {
                res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
                res.write('<!doctype html><body><p>PARTIAL</p>' + ' '.repeat(4096));
                return;
            }
            const body = pages[req.url];
            if (body === undefined) { res.writeHead(404); res.end(); return; }
            const headers = { 'content-type': 'text/html; charset=utf-8' };
            if (req.url === '/trusted-types') headers['content-security-policy'] = "require-trusted-types-for 'script'";
            res.writeHead(200, headers);
            res.end('<!doctype html><title>fixture</title><body style="margin:40px">' +
                body.replaceAll('PORT', server.address().port));
        });
        await new Promise(resolve => server.listen(0, resolve));
        base = 'http://127.0.0.1:' + server.address().port;
        browser = await playwright[engine].launch({ executablePath: process.env.BROWSER_PATH || undefined });
    });
    after(async () => {
        if (browser) await browser.close();
        if (server) { server.closeAllConnections(); server.close(); }
    });

    // Opens a fixture in selection mode. `errors` must stay empty.
    async function open(url, waitUntil = 'load') {
        const context = await browser.newContext({ viewport: { width: 1000, height: 700 } });
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        await page.addInitScript({ content: `(() => {
            if (window.__injected) return;
            window.__injected = true;
            window.GM_getValue = () => undefined;
            window.GM_setValue = window.GM_registerMenuCommand = window.GM_setClipboard = () => {};
            window.GM_addStyle = css => {
                const style = document.createElement('style');
                style.textContent = css;
                document.documentElement.appendChild(style);
            };
            document.addEventListener('DOMContentLoaded', () => {${source}\n});
        })();` });
        await page.goto(base + url, { waitUntil });
        await page.keyboard.press('Control+m');
        await page.locator('.h2m-tip').first().waitFor();
        const box = () => page.evaluate(() => {
            const el = [...document.documentElement.children].find(n => n.classList.contains('h2m-ui'));
            return el && el.style.display !== 'none' ? el.textContent.split('  ')[0] : null;
        });
        return {
            page, errors, box,
            async hover(selector) {
                const r = await page.locator(selector).first().boundingBox();
                await page.mouse.move(r.x + 4, r.y + r.height / 2);
                await page.mouse.move(r.x + 6, r.y + r.height / 2);
            },
            async press(...keys) { for (const key of keys) await page.keyboard.press(key); },
            async markdown() {
                await page.locator('.h2m-modal textarea').waitFor({ timeout: 4000 });
                return page.locator('.h2m-modal textarea').inputValue();
            },
            notice: () => page.locator('.h2m-notice').textContent({ timeout: 4000 }),
            async close() {
                await context.close();
                assert.deepEqual(errors, []);
            }
        };
    }
    const words = markdown => markdown.match(/[A-Z][A-Z0-9-]{2,}/g);

    // Converts the parent of #lead, i.e. an ordinary wrapper around the fixture.
    async function convertWrapper(url) {
        const t = await open(url);
        await t.hover('#lead');
        await t.press('ArrowUp', 'Enter');
        return { t, markdown: await t.markdown() };
    }

    test('a wrapper exports shadow content and slotted content once, in rendered order', async () => {
        const { t, markdown } = await convertWrapper('/mixed');
        assert.deepEqual(words(markdown), ['BEFORE', 'TITLE', 'MAIN', 'FOOTER', 'AFTER']);
        await t.close();
    });

    test('text assigned to a default slot is exported', async () => {
        const { t, markdown } = await convertWrapper('/text-slot');
        assert.deepEqual(words(markdown), ['BEFORE', 'ARTICLE']);
        await t.close();
    });

    test('selecting inside a component exports what its slot shows', async () => {
        const t = await open('/text-slot');
        await t.hover('#box');
        await t.press('Enter');
        assert.deepEqual(words(await t.markdown()), ['ARTICLE']);
        await t.close();
    });

    test('named, repeated, nested and fallback slots keep their order', async () => {
        const { t, markdown } = await convertWrapper('/slots');
        assert.deepEqual(words(markdown), ['BEFORE', 'FIRST-1', 'FIRST-2', 'INNER', 'SECOND', 'DEFAULT']);
        await t.close();
    });

    test('live form values are exported', async () => {
        const { t, markdown } = await convertWrapper('/form');
        assert.deepEqual(words(markdown), ['BEFORE', 'TYPED', 'WRITTEN']);
        assert.match(markdown, /\[x\]/);
        assert.match(markdown, /two/);
        assert.doesNotMatch(markdown, /old|one/);
        await t.close();
    });

    test('a wrapper includes readable visible iframes and says when one could not be read', async () => {
        const { t, markdown } = await convertWrapper('/frame');
        assert.deepEqual(words(markdown), ['BEFORE', 'ALPHA', 'BRAVO', 'AFTER']);
        assert.match(await t.notice(), /^1 embedded frame /);
        await t.close();
    });

    test('iframes hidden with CSS are neither exported nor reported', async () => {
        const { t, markdown } = await convertWrapper('/hidden-frames');
        assert.deepEqual(words(markdown), ['BEFORE', 'ALPHA', 'BRAVO']);
        assert.equal(await t.page.locator('.h2m-notice').count(), 0);
        await t.close();
    });

    test('iframes that are still loading are reported, and what they have so far is kept', async () => {
        const t = await open('/loading', 'domcontentloaded');
        await t.page.frameLocator('#partial').getByText('PARTIAL').waitFor();
        await t.hover('#lead');
        await t.press('ArrowUp', 'Enter');
        assert.deepEqual(words(await t.markdown()), ['BEFORE', 'PARTIAL']);
        assert.match(await t.notice(), /^2 embedded frames had not finished loading/);
        await t.close();
    });

    test('when only an unreadable iframe is selected, the message is about the iframe', async () => {
        const t = await open('/only-frame');
        await t.hover('#lead');
        await t.press('ArrowUp', 'Enter');
        const notice = await t.notice();
        assert.match(notice, /^Nothing to convert in div#outer\. 1 embedded frame could not be included.*inside the frame/);
        assert.doesNotMatch(notice, /press Z/);
        assert.equal(await t.page.locator('.h2m-modal').count(), 0);
        await t.close();
    });

    test('an empty layer explains itself, and Z then reaches the content under it', async () => {
        const t = await open('/layer');
        await t.hover('#p1');
        assert.equal(await t.box(), 'div#shield');
        await t.press('Enter');
        assert.match(await t.notice(), /div#shield.*press Z/);
        assert.equal(await t.page.locator('.h2m-modal').count(), 0);
        await t.page.locator('.h2m-tip:not(.h2m-notice)').waitFor();
        await t.hover('#p2');
        await t.press('z');
        assert.equal(await t.box(), 'p#p2');
        await t.press('ArrowUp', 'Enter');
        assert.deepEqual(words(await t.markdown()), ['ALPHA', 'BRAVO']);
        await t.close();
    });

    test('Z and Shift+Z walk the layers inside a shadow root', async () => {
        const t = await open('/shadow-layer');
        await t.hover('#deep');
        assert.equal(await t.box(), 'div#shield (shadow)');
        await t.press('z');
        assert.equal(await t.box(), 'p#deep (shadow)');
        await t.press('z');
        assert.equal(await t.box(), 'div#under (shadow)');
        await t.press('Shift+Z', 'Shift+Z');
        assert.equal(await t.box(), 'div#shield (shadow)');
        await t.close();
    });

    test('conversion works on a page that enforces Trusted Types', async () => {
        const t = await open('/trusted-types');
        await t.hover('#p1');
        await t.press('ArrowUp', 'Enter');
        assert.deepEqual(words(await t.markdown()), ['ALPHA', 'BRAVO']);
        await t.close();
    });

    for (const [name, from, to, expected] of [
        ['a cell keeps its paragraphs', '#lead', 'td#lead', 'ONE\n\nTWO'],
        ['a layout row keeps its paragraphs', '#lead', 'tr', 'ONE\n\nTWO\n\nTHREE'],
        ['a data row keeps its cells apart', '#data', 'tr', '| FOUR | FIVE |']
    ]) {
        test('part of a table selected by itself: ' + name, async () => {
            const t = await open('/cells');
            await t.hover(from);
            for (let i = 0; i < 4 && await t.box() !== to; i++) await t.press('ArrowUp');
            assert.equal(await t.box(), to);
            await t.press('Enter');
            assert.equal(await t.markdown(), expected);
            await t.close();
        });
    }
});
