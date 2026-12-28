const http = require('node:http');
const https = require('node:https');
const http2 = require('node:http2');
const net = require('node:net');
const tls = require('node:tls');
const dgram = require('node:dgram');

/** How this ends: with what it says, or with the error. */
const ending = (start) =>
  new Promise((done) => {
    const fail = (error) => done(error.cause?.message ?? error.message);
    setTimeout(done, 2000, 'nothing happened');
    try {
      start(done, fail);
    } catch (error) {
      fail(error);
    }
  });
const on = (thing, event, done, fail) => thing.on('error', fail).on(event, () => done('reached'));
const read = (answer) => answer.text();

/** Each way out of a program, and how it ends. `moved` is a server on this machine that sends every request on. */
module.exports = async function doors(host, port, moved) {
  const at = `${host}:${port}`;
  const ways = {
    net: (done, fail) => on(net.connect(port, host), 'connect', done, fail),
    tls: (done, fail) => on(tls.connect(port, host), 'secureConnect', done, fail),
    http: (done, fail) => on(http.get(`http://${at}`), 'response', done, fail),
    'http with options': (done, fail) => on(http.request({ host, port }).end(), 'response', done, fail),
    https: (done, fail) => on(https.get(`https://${at}`), 'response', done, fail),
    http2: (done, fail) => {
      const session = http2.connect(`http://${at}`).on('error', fail);
      on(session.request().end(), 'response', done, () => {});
    },
    fetch: (done, fail) => fetch(`http://${at}`).then(read).then(done, fail),
    'fetch with a request': (done, fail) =>
      fetch(new Request(`http://${at}`, { method: 'POST', body: 'a' })).then(read).then(done, fail),
    ...(moved && {
      'fetch that is sent on': (done, fail) =>
        fetch(`http://127.0.0.1:${moved}`).then(read).then(done, fail)
    }),
    udp: (done, fail) => {
      const socket = dgram.createSocket('udp4');
      try {
        socket.send('a', port, host, () => done('reached'));
      } finally {
        socket.unref();
      }
    }
  };
  // Node gives no reason, and its WebSocket goes the same way as its fetch.
  if (process.versions.bun || process.versions.deno) {
    ways.websocket = (done, fail) => {
      const socket = new WebSocket(`ws://${at}`);
      socket.onopen = () => done('reached');
      socket.onerror = (event) => fail(event.error ?? new Error(event.message || 'it failed'));
    };
  }
  if (process.versions.bun) {
    // Bun has these in it.
    ways['node-fetch'] = (done, fail) => require('node-fetch')(`http://${at}`).then(read).then(done, fail);
    ways.undici = (done, fail) => require('undici').fetch(`http://${at}`).then(read).then(done, fail);
    ways['undici request'] = (done, fail) => require('undici').request(`http://${at}`).then(done, fail);
    ways.ws = (done, fail) => on(new (require('ws'))(`ws://${at}`), 'open', done, fail);
  }
  const ends = await Promise.all(Object.values(ways).map(ending));
  return Object.fromEntries(Object.keys(ways).map((name, i) => [name, ends[i]]));
};
