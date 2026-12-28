const { parentPort } = require('node:worker_threads');
const doors = require('./doors.cjs');

parentPort.once('message', (host) => doors(host, 80).then((ends) => parentPort.postMessage(ends)));
