const { Worker } = require('node:worker_threads');
const doors = require('./doors.cjs');

/** What a program can do, and what a thread of it can. */
const thread = new Worker(`${__dirname}/thread.cjs`);
thread.postMessage(process.argv[2]);
thread.once('message', async (ofThread) => {
  console.log(JSON.stringify([await doors(process.argv[2], 80), ofThread]));
  process.exit();
});
