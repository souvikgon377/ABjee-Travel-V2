import http from 'node:http';

const PATCH_FLAG = Symbol.for('abjee.next.headersHasOwnPropertyCompat');
const globalStore = globalThis as Record<symbol, boolean | undefined>;

/**
 * Node.js 27 alpha sets a null prototype on IncomingMessage.headers,
 * while Next.js 16.5.3 calls headers.hasOwnProperty(...) directly inside
 * checkIsOnDemandRevalidate(). Defining a non-enumerable hasOwnProperty
 * keeps the null prototype intact (preserving prototype-pollution protection)
 * and is a no-op on Node 20/22/24 LTS.
 */
if (!globalStore[PATCH_FLAG]) {
  globalStore[PATCH_FLAG] = true;

  const originalEmit = http.Server.prototype.emit;
  http.Server.prototype.emit = function patchedEmit(
    this: http.Server,
    eventName: string | symbol,
    ...args: unknown[]
  ): boolean {
    if (eventName === 'request') {
      const req = args[0] as http.IncomingMessage | undefined;
      const headers = req?.headers as Record<string, unknown> | undefined;
      if (headers && typeof headers === 'object' && typeof headers.hasOwnProperty !== 'function') {
        try {
          Object.defineProperty(headers, 'hasOwnProperty', {
            value: Object.prototype.hasOwnProperty,
            enumerable: false,
            writable: false,
            configurable: true,
          });
        } catch {
          // Ignore if headers object is non-extensible.
        }
      }
    }
    return originalEmit.apply(this, [eventName, ...args] as Parameters<typeof originalEmit>);
  };
}
