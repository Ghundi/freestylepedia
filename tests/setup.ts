// Node 25+ has its own localStorage and sessionStorage globals, which are empty unless Node is started with
// --localstorage-file. Vitest's jsdom environment does not replace a global that Node already has, so the
// tests would see Node's instead of jsdom's. Put jsdom's back (a no-op on Node 22, where they are already jsdom's).
const dom = (globalThis as { jsdom?: { window: Window } }).jsdom
if (dom) {
  for (const key of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true })
  }
}
