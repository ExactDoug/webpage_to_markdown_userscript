// Run: node --test tests/selection.test.cjs
// The production IIFE, event registration, selection, highlight, timers and
// frame message handlers execute unchanged. Stub only the browser surfaces,
// lazy rendering/conversion boundary and GM APIs; this is not a browser test.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const scriptPath = process.env.USERSCRIPT_PATH ||
    path.join(__dirname, '..', 'General', 'html2md.user.js');
const source = fs.readFileSync(scriptPath, 'utf8');
const close = source.lastIndexOf('\n})();');
assert.ok(close !== -1, 'userscript IIFE closure not found');
const instrumented = source.slice(0, close) + `
    // No production test hooks: record the element that would be converted.
    ensureLibs = () => Promise.resolve(libs = { marked: { parse: text => text } });
    convertToMarkdown = element => __test.convert(element);
    showMarkdownModal = markdown => __test.modal(markdown);
    tip = () => __test.guide();
` + source.slice(close);

class EventTarget {
    constructor() { this.listeners = new Map(); }
    addEventListener(type, fn) {
        const listeners = this.listeners.get(type) || [];
        listeners.push(fn);
        this.listeners.set(type, listeners);
    }
    fire(type, event) {
        for (const fn of this.listeners.get(type) || []) {
            fn(event);
            if (event.stopped) break;
        }
    }
}

class Element {
    constructor(doc, tag, id = '') {
        this.ownerDocument = doc;
        this.nodeName = tag.toUpperCase();
        this.nodeType = 1;
        this.id = id;
        this.children = [];
        this.parentNode = null;
        this.className = '';
        this.style = {};
        this.textContent = '';
        this.shadowRoot = null;
    }
    get parentElement() { return this.parentNode instanceof Element ? this.parentNode : null; }
    get firstElementChild() { return this.children[0] || null; }
    get nextElementSibling() {
        const siblings = this.parentNode?.children || [];
        return siblings[siblings.indexOf(this) + 1] || null;
    }
    get previousElementSibling() {
        const siblings = this.parentNode?.children || [];
        return siblings[siblings.indexOf(this) - 1] || null;
    }
    get isConnected() { return this.getRootNode() === this.ownerDocument ||
        (this.getRootNode() instanceof ShadowRoot && this.getRootNode().host.isConnected); }
    get classList() { return this.className.split(/\s+/).filter(Boolean); }
    getRootNode() { return this.parentNode ? this.parentNode.getRootNode() : this; }
    appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        this.children.push(child);
        child.parentNode = this;
        return child;
    }
    removeChild(child) {
        const index = this.children.indexOf(child);
        assert.notEqual(index, -1);
        this.children.splice(index, 1);
        child.parentNode = null;
        return child;
    }
    setAttribute(name, value) { this[name] = value; }
    closest(selector) {
        assert.equal(selector, '.h2m-ui');
        for (let node = this; node; node = node.parentElement) {
            if (node.classList.includes('h2m-ui')) return node;
        }
        return null;
    }
    getBoundingClientRect() { return { left: 20, top: 30, width: 200, height: 100, right: 220, bottom: 130 }; }
    attachShadow() { return this.shadowRoot = new ShadowRoot(this); }
}

class ShadowRoot {
    constructor(host) {
        this.host = host;
        this.children = [];
        this.hit = null;
    }
    getRootNode() { return this; }
    get firstElementChild() { return this.children[0] || null; }
    appendChild(child) { return Element.prototype.appendChild.call(this, child); }
    removeChild(child) { return Element.prototype.removeChild.call(this, child); }
    elementFromPoint() { return this.hit; }
}

class Document extends EventTarget {
    constructor() {
        super();
        this.documentElement = new Element(this, 'html');
        this.documentElement.parentNode = this;
        this.body = this.documentElement.appendChild(new Element(this, 'body', 'body'));
        this.hit = null;
        this.stack = null;
    }
    getRootNode() { return this; }
    createElement(tag) { return new Element(this, tag); }
    elementFromPoint() { return this.hit; }
    elementsFromPoint() { return this.stack || [this.hit]; }
}

class World {
    constructor() {
        this.time = 1000;
        this.nextTimer = 0;
        this.timers = new Map();
        this.messages = [];
        this.current = null;
        this.autoFlush = true;
        this.top = this.frame();
    }
    frame(options) {
        const frame = new Frame(this, options);
        if (this.top) {
            this.top.window[this.top.window.length++] = frame.window;
        }
        return frame;
    }
    run(frame, fn) {
        const previous = this.current;
        this.current = frame;
        try { return fn(); } finally { this.current = previous; }
    }
    flush() {
        while (this.messages.length) {
            const { frame, event } = this.messages.shift();
            this.run(frame, () => frame.window.fire('message', event));
        }
    }
    async settle() {
        // Resolve conversion/start promises and the messages they post to
        // other frames, including top-frame stop broadcasts.
        for (let i = 0; i < 4; i++) {
            await Promise.resolve();
            this.flush();
        }
    }
    advance(ms) {
        const end = this.time + ms;
        while (true) {
            const next = [...this.timers].filter(([, t]) => t.at <= end)
                .sort((a, b) => a[1].at - b[1].at)[0];
            if (!next) break;
            const [id, timer] = next;
            this.time = timer.at;
            this.timers.delete(id);
            timer.fn();
        }
        this.time = end;
    }
}

class Frame {
    // clockSkew: how far this document's performance clock runs ahead of the
    // others. Real ones drift apart when the machine sleeps or NTP steps.
    constructor(world, { clockSkew = 0 } = {}) {
        this.world = world;
        this.document = new Document();
        this.window = new EventTarget();
        this.window.length = 0;
        this.window.self = this.window;
        this.window.top = world.top?.window || this.window;
        this.window.innerHeight = 800;
        this.window.postMessage = data => world.messages.push({
            frame: this, event: { data, source: world.current?.window }
        });
        this.converted = [];
        this.modals = [];
        this.menu = null;
        const globals = {
            window: this.window,
            document: this.document,
            ShadowRoot,
            GM_getValue: () => undefined,
            GM_setValue() {},
            GM_addStyle() {},
            GM_setClipboard() {},
            GM_registerMenuCommand: (_label, callback) => { this.menu = callback; },
            Date: class extends Date { static now() { return world.time; } },
            performance: { timeOrigin: clockSkew, now: () => world.time },
            setTimeout: (fn, ms) => {
                const id = ++world.nextTimer;
                world.timers.set(id, { fn, at: world.time + ms });
                return id;
            },
            clearTimeout: id => world.timers.delete(id),
            __test: {
                convert: element => { this.converted.push(element); return element.id; },
                modal: markdown => this.modals.push(markdown),
                guide: () => {
                    const guide = this.document.createElement('div');
                    guide.className = 'h2m-ui h2m-tip';
                    return this.document.body.appendChild(guide);
                }
            }
        };
        vm.runInNewContext(instrumented, globals, { filename: scriptPath });
        const doc = this.document;
        const add = (parent, tag, id) => parent.appendChild(new Element(doc, tag, id));
        this.root = add(doc.body, 'main', 'root');
        this.parent = add(this.root, 'article', 'parent');
        this.first = add(this.parent, 'section', 'first');
        this.firstLeaf = add(this.first, 'p', 'first-leaf');
        this.second = add(this.parent, 'section', 'second');
        this.leaf = add(this.second, 'p', 'leaf');
        this.other = add(this.root, 'aside', 'other');
    }
    start() {
        this.world.run(this, () => this.menu());
        this.world.flush();
    }
    event(type, target, props = {}) {
        const event = {
            target, clientX: 100, clientY: 100,
            altKey: false, ctrlKey: false, shiftKey: false,
            composedPath: () => [target],
            preventDefault() { this.prevented = true; },
            stopImmediatePropagation() { this.stopped = true; },
            ...props
        };
        this.world.run(this, () => this.document.fire(type, event));
        if (this.world.autoFlush) this.world.flush();
        return event;
    }
    hover(target, x = 100, y = 100) {
        this.document.hit = target;
        return this.event('mousemove', target, { clientX: x, clientY: y });
    }
    wheel(deltaY, { mode = 0, target = this.document.hit, x = 100, y = 100, ...props } = {}) {
        this.document.hit = target;
        return this.event('wheel', target, { deltaY, deltaMode: mode, clientX: x, clientY: y, ...props });
    }
    key(key, props = {}) { return this.event('keydown', this.document.hit, { key, ...props }); }
    click(target = this.document.hit) { return this.event('mousedown', target); }
    highlight() {
        const box = this.document.documentElement.children.find(node => node.className === 'h2m-ui');
        return box?.style.display === 'block' ? box.firstElementChild.textContent.split(' ')[0] : null;
    }
    assertHighlight(element) {
        assert.equal(this.highlight(), element ? element.nodeName.toLowerCase() + '#' + element.id : null);
    }
}

test('click after wheel expansion exports the highlighted multi-child parent, not the clicked leaf', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    f.wheel(-120);
    f.world.advance(150);
    f.wheel(-120);
    f.assertHighlight(f.parent);
    f.click(f.leaf);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.parent]);
    assert.deepEqual(f.modals, ['parent']);
});

test('click exports the entire highlighted ancestor despite pointer jitter or a different hit', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    f.wheel(-120);
    f.assertHighlight(f.second);
    f.hover(f.leaf, 102, 103);
    f.hover(f.leaf, 105, 102);
    f.assertHighlight(f.second);
    const click = f.click(f.leaf);
    assert.ok(click.prevented && click.stopped);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.second]);
    assert.deepEqual(f.modals, ['second']);
    f.assertHighlight(null);
});

test('Enter exports the same highlighted target and does not re-hit-test', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    f.wheel(-120, { mode: 1 });
    f.wheel(-120, { mode: 1 });
    f.assertHighlight(f.parent);
    f.document.hit = f.firstLeaf;
    f.key('Enter');
    await f.world.settle();
    assert.deepEqual(f.converted, [f.parent]);
});

test('click without a prior hover still selects and confirms', async () => {
    const { top: f } = new World();
    f.start();
    f.click(f.leaf);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.leaf]);
});

test('exact non-first child history reverses multiple levels, LIFO', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    for (const target of [f.second, f.parent, f.root]) {
        f.wheel(-1, { mode: 1 });
        f.assertHighlight(target);
    }
    for (const target of [f.parent, f.second, f.leaf]) {
        f.wheel(1, { mode: 1 });
        f.assertHighlight(target);
    }
});

test('without history wheel-down chooses the direct branch under the pointer', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.parent);
    f.wheel(120, { target: f.leaf });
    f.assertHighlight(f.second);
});

test('intentional pointer movement resets wheel history, including returning to an old parent', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.second);
    f.wheel(-120);
    f.assertHighlight(f.parent);
    f.hover(f.other, 130, 110);
    f.assertHighlight(f.other);
    f.hover(f.parent, 160, 110);
    f.wheel(120, { target: f.firstLeaf, x: 160, y: 110 });
    f.assertHighlight(f.first);
});

test('keyboard Up/Down and sibling navigation work and supersede the wheel traversal', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.second);
    f.wheel(-120);
    assert.ok(f.key('ArrowDown').prevented);
    f.assertHighlight(f.first);
    assert.ok(f.key('ArrowRight').prevented);
    f.assertHighlight(f.second);
    assert.ok(f.key('ArrowLeft').prevented);
    f.assertHighlight(f.first);
    assert.ok(f.key('ArrowUp').prevented);
    f.assertHighlight(f.parent);
    f.wheel(120, { target: f.firstLeaf });
    f.assertHighlight(f.first);
    f.click(f.second);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.first]);
});

test('mixed-magnitude and large pixel bursts navigate one level and rearm after quiet', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    f.wheel(-12);
    f.assertHighlight(f.leaf);
    for (const delta of [-12, -96, -90, -120, -120]) f.wheel(delta);
    f.assertHighlight(f.second);
    f.world.advance(149);
    f.wheel(-100);
    f.assertHighlight(f.second);
    f.world.advance(150);
    f.wheel(-100);
    f.wheel(-100);
    f.assertHighlight(f.parent);
    f.wheel(100);
    f.assertHighlight(f.second);
    f.wheel(100);
    f.assertHighlight(f.second);
    f.world.advance(150);
    f.wheel(100);
    f.assertHighlight(f.leaf);
});

test('mouse-wheel detents reported in pixel mode move one level each, however fast', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    // Chromium on Windows: deltaMode 0, 100px and wheelDelta 120 per detent.
    const detent = direction => f.wheel(100 * direction, { wheelDeltaY: -120 * direction });
    for (const target of [f.second, f.parent, f.root]) {
        detent(-1);
        f.assertHighlight(target);
        f.world.advance(40);
    }
    for (const target of [f.parent, f.second, f.leaf]) {
        detent(1);
        f.assertHighlight(target);
        f.world.advance(40);
    }
});

test('a touchpad burst that happens to contain a detent-sized event is still one step', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    for (const delta of [-7, -30, -120, -240, -64, -120, -9]) {
        f.wheel(delta, { wheelDeltaY: -delta });
        f.world.advance(10);
    }
    f.assertHighlight(f.second);
});

test('small, zero, nonfinite, horizontal and pinch input does not cause unintended navigation', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    for (const delta of [0, NaN, Infinity, -5, -5]) f.wheel(delta);
    f.wheel(-120, { ctrlKey: true });
    f.assertHighlight(f.leaf);
    f.world.advance(150);
    f.wheel(-15);
    f.assertHighlight(f.leaf);
    f.wheel(-10);
    f.assertHighlight(f.second);
});

test('direction reversal discards subthreshold accumulation', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.parent);
    f.wheel(-20);
    f.wheel(10, { target: f.leaf });
    f.assertHighlight(f.parent);
    f.wheel(14, { target: f.leaf });
    f.assertHighlight(f.second);
});

test('rapid discrete line/page-mode wheel events remain one step per event', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.leaf);
    f.wheel(-1, { mode: 1 });
    f.assertHighlight(f.second);
    f.wheel(-1, { mode: 1 });
    f.assertHighlight(f.parent);
    f.wheel(-1, { mode: 2 });
    f.assertHighlight(f.root);
    f.wheel(1, { mode: 2 });
    f.assertHighlight(f.parent);
    f.wheel(1, { mode: 1 });
    f.assertHighlight(f.second);
});

test('reparented and disconnected history children cannot escape the selected subtree', () => {
    for (const reparent of [false, true]) {
        const { top: f } = new World();
        f.start();
        f.hover(f.second);
        f.wheel(-120);
        f.assertHighlight(f.parent);
        if (reparent) f.other.appendChild(f.second);
        else f.parent.removeChild(f.second);
        f.wheel(120, { target: f.firstLeaf });
        f.assertHighlight(f.first);
    }
});

test('removed selected node is not silently replaced by a fresh hit on confirmation', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.second);
    f.parent.removeChild(f.second);
    f.click(f.first);
    await f.world.settle();
    assert.deepEqual(f.converted, []);
    f.assertHighlight(null);
    f.hover(f.first);
    f.click(f.first);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.first]);
});

test('Escape and immediate restart rearm pixel gestures and discard old history', () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.second);
    f.wheel(-30);
    f.assertHighlight(f.parent);
    f.key('Escape');
    f.assertHighlight(null);
    f.start();
    f.hover(f.second);
    f.wheel(-30);
    f.assertHighlight(f.parent);
    f.key('Escape');
    f.start();
    f.hover(f.parent);
    f.wheel(30, { target: f.firstLeaf });
    f.assertHighlight(f.first);
});

test('iframe ownership is relayed to siblings and resets selection, history and gesture state', async () => {
    const world = new World();
    const a = world.frame();
    const b = world.frame();
    world.top.start();
    world.top.hover(world.top.leaf);
    a.hover(a.second);
    world.top.assertHighlight(null);
    a.wheel(-30);
    a.assertHighlight(a.parent);
    b.hover(b.leaf); // ownership moves from sibling iframe A to B
    a.assertHighlight(null);
    b.assertHighlight(b.leaf);
    a.hover(a.parent);
    b.assertHighlight(null);
    a.wheel(-30);
    a.assertHighlight(a.root); // prior consumed gesture must not survive
    a.wheel(30);
    a.assertHighlight(a.parent);
    a.wheel(1, { mode: 1, target: a.firstLeaf });
    a.assertHighlight(a.first); // old history must not restore second
    a.click(a.second);
    await world.settle();
    assert.deepEqual(a.converted, [a.first]);
    assert.deepEqual(world.top.modals, ['first']);
    a.assertHighlight(null);
    b.assertHighlight(null);
});

test('Escape in an iframe clears selection in all frames', () => {
    const world = new World();
    const a = world.frame();
    const b = world.frame();
    world.top.start();
    a.hover(a.leaf);
    a.key('Escape');
    for (const f of [world.top, a, b]) {
        f.hover(f.leaf);
        f.assertHighlight(null);
    }
});

test('open shadow roots preserve parent/history, pointer-directed descent and keyboard navigation', async () => {
    const { top: f } = new World();
    const host = f.parent.appendChild(new Element(f.document, 'div', 'host'));
    const shadow = host.attachShadow();
    const shadowFirst = shadow.appendChild(new Element(f.document, 'p', 'shadow-first'));
    const shadowSecond = shadow.appendChild(new Element(f.document, 'p', 'shadow-second'));
    f.start();
    f.hover(shadowSecond);
    f.wheel(-120, { target: shadowSecond });
    f.assertHighlight(host);
    f.wheel(120, { target: shadowSecond });
    f.assertHighlight(shadowSecond);
    f.key('ArrowUp');
    f.assertHighlight(host);
    f.key('ArrowDown');
    f.assertHighlight(shadowFirst);
    f.key('ArrowUp');
    shadow.hit = shadowSecond;
    f.wheel(120, { target: host });
    f.assertHighlight(shadowSecond);
    f.click(host);
    await f.world.settle();
    assert.deepEqual(f.converted, [shadowSecond]);
});

test('Z peeling, then click, preserves the deliberately selected underlying layer', async () => {
    const { top: f } = new World();
    f.start();
    f.hover(f.other);
    f.document.stack = [f.other, f.leaf, f.second, f.parent];
    f.key('z');
    f.assertHighlight(f.leaf);
    f.hover(f.other, 101, 101);
    f.assertHighlight(f.leaf);
    f.click(f.other);
    await f.world.settle();
    assert.deepEqual(f.converted, [f.leaf]);
});


test('delayed frame claims cannot discard a more recent wheel-adjusted selection', () => {
    const world = new World();
    const a = world.frame();
    const b = world.frame();
    world.top.start();
    world.autoFlush = false;
    a.hover(a.leaf);
    world.advance(5);
    world.top.hover(world.top.leaf);
    world.top.wheel(-30);
    world.flush();
    world.top.assertHighlight(world.top.second);
    a.assertHighlight(null);

    world.advance(5);
    a.hover(a.leaf);
    world.advance(5);
    b.hover(b.leaf);
    b.wheel(-30);
    world.flush();
    b.assertHighlight(b.second);
    a.assertHighlight(null);
    world.top.assertHighlight(null);
});

test('an iframe whose clock runs ahead cannot take the selection back from the top page', async () => {
    const world = new World();
    const { top } = world;
    const ahead = world.frame({ clockSkew: 3600000 });
    top.start();
    ahead.hover(ahead.leaf);
    world.advance(200);
    top.hover(top.leaf);
    ahead.assertHighlight(null);
    world.advance(200);
    top.wheel(-30);
    top.assertHighlight(top.second);
    world.advance(200);
    top.click(top.leaf);
    await world.settle();
    assert.deepEqual(top.converted, [top.second]);
});
