/** Loading this file guards the network. The process that runs tests does, and so do the threads and JavaScript programs that tests start. */
const dgram = require('node:dgram');
const Module = require('node:module');
const net = require('node:net');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const threads = require('node:worker_threads');

const HERE = /^(localhost|.*\.localhost|127(\.\d+){3}|::1|::ffff:127(\.\d+){3}|0\.0\.0\.0|::)$/i;
const MOVED = [301, 302, 303, 307, 308];
const MOST_MOVES = 20;
const { bun, deno } = process.versions;

const hostOf = (url) => URL.canParse(url) && new URL(url).hostname;

/** Puts something in front of a function or a class, which stays the same in every other way. */
function before(owner, name, handler) {
  const value = new Proxy(owner[name], handler);
  Object.defineProperty(owner, name, { value, writable: true, configurable: true });
}

function guardSockets(check) {
  const { connect } = net.Socket.prototype;
  const { send, connect: connectUdp } = dgram.Socket.prototype;

  net.Socket.prototype.connect = function guarded(...args) {
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const target =
      first !== null && typeof first === 'object'
        ? first
        : { host: typeof second === 'string' ? second : undefined };
    try {
      check(target.path ? undefined : target.host);
    } catch (refusal) {
      process.nextTick(() => this.destroy(refusal));
      return this;
    }
    return connect.apply(this, args);
  };
  dgram.Socket.prototype.send = function guarded(...args) {
    check(args.slice(1).find((arg) => typeof arg === 'string'));
    return send.apply(this, args);
  };
  dgram.Socket.prototype.connect = function guarded(port, host, ...rest) {
    check(typeof host === 'string' ? host : undefined);
    return connectUdp.call(this, port, host, ...rest);
  };
}

/** Looks at every address on the way, because a server on this machine can send a request on to another. */
async function follow(fetch, check, input, init) {
  const asked = (name) => init?.[name] ?? (input instanceof Request ? input[name] : undefined);
  let url = input instanceof Request ? input.url : String(input);
  const look = () => check(init?.unix ? undefined : hostOf(url));
  look();
  if ((asked('redirect') ?? 'follow') !== 'follow') {
    return fetch(input, init);
  }
  let method = asked('method')?.toUpperCase() ?? 'GET';
  let body = init?.body ?? (input instanceof Request && input.body ? input.clone().body : undefined);
  const headers = new Headers(asked('headers'));
  let response = await fetch(input, { ...init, redirect: 'manual' });
  for (let moves = 1; MOVED.includes(response.status) && response.headers.has('location'); moves += 1) {
    if (moves > MOST_MOVES) {
      throw new TypeError('fetch failed: redirect count exceeded');
    }
    const from = new URL(url);
    const to = new URL(response.headers.get('location'), url);
    url = to.href;
    look();
    if (response.status === 303 ? !['GET', 'HEAD'].includes(method) : response.status < 303 && method === 'POST') {
      method = 'GET';
      body = undefined;
      ['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type'].forEach((name) => headers.delete(name));
    }
    if (from.origin !== to.origin) {
      ['authorization', 'cookie', 'host', 'proxy-authorization'].forEach((name) => headers.delete(name));
    }
    await response.arrayBuffer();
    response = await fetch(url, { ...init, signal: asked('signal'), method, body, headers, redirect: 'manual' });
    Object.defineProperty(response, 'redirected', { value: true });
  }
  return response;
}

/** Bun has copies of these packages in it, and takes them also when a project installed its own. */
function guardCopies(fetching, socket) {
  const itself = (names, handler) => (real) =>
    new Proxy(real, { ...handler, get: (of, name, me) => (names.includes(name) ? me : of[name]) });
  const copies = {
    'node-fetch': itself(['default', 'fetch'], fetching),
    'isomorphic-fetch': itself(['default', 'fetch'], fetching),
    ws: itself(['default', 'WebSocket'], socket),
    undici(real) {
      before(real, 'fetch', fetching);
      before(real, 'request', fetching);
      return real;
    }
  };
  for (const [name, guard] of Object.entries(copies)) {
    const copy = new Module(name);
    let guarded;
    Object.defineProperty(copy, 'exports', {
      get() {
        if (!guarded) {
          delete require.cache[name];
          guarded = guard(require(name));
          require.cache[name] = copy;
        }
        return guarded;
      }
    });
    copy.loaded = true;
    require.cache[name] = copy;
  }
}

/** Bun and Deno have doors of their own, that do not go through `net`. In Node all of them do. */
function guardDoors(check) {
  const fetching = { apply: (fetch, _this, [input, init]) => follow(fetch, check, input, init) };
  const socket = {
    construct(target, args, self) {
      check(hostOf(args[0]));
      return Reflect.construct(target, args, self);
    }
  };
  before(globalThis, 'fetch', fetching);
  before(globalThis, 'WebSocket', socket);
  if (deno) {
    for (const name of ['connect', 'connectTls']) {
      before(Deno, name, {
        apply(connect, self, args) {
          check(args[0].hostname);
          return Reflect.apply(connect, self, args);
        }
      });
    }
    return;
  }
  guardCopies(fetching, socket);
  const http = require('node:http');
  const { connect } = Bun;
  Bun.connect = (options) => {
    check(options.unix ? undefined : options.hostname);
    return connect(options);
  };
  for (const owner of [http, require('node:https')]) {
    for (const name of ['request', 'get']) {
      before(owner, name, {
        apply(ask, self, args) {
          const options = args.find((arg) => arg && typeof arg === 'object' && !(arg instanceof URL)) ?? {};
          try {
            check(options.socketPath ? undefined : options.hostname || options.host || hostOf(args[0]));
          } catch (refusal) {
            const request = http.request({ host: '127.0.0.1', port: 1 }, args.find((arg) => typeof arg === 'function'));
            // Bun keeps the reason to itself when it did not connect yet.
            process.nextTick(() => request.destroy().emit('error', refusal));
            return request;
          }
          return Reflect.apply(ask, self, args);
        }
      });
    }
  }
}

/** Deno loads nothing before a thread, so what the thread runs loads the guard itself. */
function first(file, options) {
  if (options?.eval) {
    return `require(${JSON.stringify(__filename)});${file}`;
  }
  const url = file instanceof URL || URL.canParse(file) ? file : pathToFileURL(resolve(file));
  const text = [pathToFileURL(__filename), url].map((of) => `import ${JSON.stringify(String(of))};`).join('');
  return new URL(`data:text/javascript,${encodeURIComponent(text)}`);
}

function guardThreads() {
  const handler = {
    construct(target, [file, options], self) {
      const args = deno
        ? [first(file, options), options]
        : bun
          ? [file, { ...options, preload: [__filename, ...[options?.preload ?? []].flat()] }]
          : [file, { ...options, execArgv: ['--require', __filename, ...(options?.execArgv ?? [])] }];
      return Reflect.construct(target, args, self);
    }
  };
  before(threads, 'Worker', handler);
  if (globalThis.Worker) {
    before(globalThis, 'Worker', handler);
  }
}

/** Which hosts the settings allow. None when a program got an environment of its own, or Deno does not let it look. */
function allowedHosts() {
  try {
    return JSON.parse(process.env.BLOODWORK_NETWORK);
  } catch {
    return [];
  }
}

/** Tests may talk to this machine. Any other host must be in the settings. */
const allowed = allowedHosts();
const check = (given) => {
  const host = given && given.replace(/^\[|\]$/g, '');
  if (host && !allowed.includes(host) && !HERE.test(host)) {
    throw Object.assign(
      new Error(
        `bloodwork blocked a connection to ${host}. To allow it, add it to "network" in bloodwork.json`
      ),
      { code: 'ECONNREFUSED', host }
    );
  }
};

if (!allowed.includes('*')) {
  guardSockets(check);
  // Node gives threads the words a program started with, so in programs it is there already.
  if (bun || deno || !process.env.NODE_OPTIONS?.includes(__filename)) {
    guardThreads();
  }
  if (bun || deno) {
    guardDoors(check);
  }
  Module.syncBuiltinESMExports();
}

/** What makes the JavaScript programs that a test starts load this file too. */
module.exports = (env) =>
  allowed.includes('*')
    ? {}
    : {
        NODE_OPTIONS: `${env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(__filename)}`.trim(),
        BUN_INSPECT_PRELOAD: __filename
      };
