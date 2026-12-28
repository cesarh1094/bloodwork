import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import doors from './doors.cjs';

/** For examples in documents: no computer has it. */
const AWAY = '192.0.2.1';
type Ends = Record<string, string>;

const others = (ends: Ends) =>
  Object.entries(ends).filter(([, end]) => !end.includes(`blocked a connection to ${AWAY}`));
const answer = (thread: Worker) =>
  new Promise<Ends>((done, fail) => thread.once('message', done).once('error', fail));

const seen: string[] = [];
const server = createServer((request, response) => {
  let body = '';
  request.on('data', (part) => (body += part)).on('end', () => {
    seen.push(`${request.method} ${request.url} ${body} ${request.headers.authorization ?? ''}`.trim());
    const [, status, to] = /^\/(\d+)(\/.*)/.exec(request.url ?? '') ?? [];
    response.writeHead(Number(status ?? 200), to ? { location: to } : {}).end(to ? '' : `${request.method} ${body}`);
  });
});
const away = createServer((_request, response) => {
  response.writeHead(302, { location: `http://${AWAY}/` }).end();
});
const portOf = (of: typeof server) => (of.address() as AddressInfo).port;

beforeAll(async () => {
  for (const each of [server, away]) {
    await new Promise<void>((done) => each.listen(0, done));
  }
});
afterAll(() => {
  server.close();
  away.close();
});

it('lets no test reach another computer', async () => {
  expect(others(await doors(AWAY, 80, portOf(away)))).toEqual([]);
});

it('lets no thread do it', async () => {
  const thread = new Worker(join(__dirname, 'thread.cjs'));
  thread.postMessage(AWAY);
  expect(others(await answer(thread))).toEqual([]);
  await thread.terminate();
});

it('lets no thread made from text do it', async () => {
  const code = `require('node:worker_threads').parentPort.once('message', ([file, host]) =>
    require(file)(host, 80).then((ends) => require('node:worker_threads').parentPort.postMessage(ends)))`;
  const thread = new Worker(code, { eval: true });
  thread.postMessage([join(__dirname, 'doors.cjs'), AWAY]);
  expect(others(await answer(thread))).toEqual([]);
  await thread.terminate();
});

it('lets no program do it, and no thread of that program', async () => {
  const said = await new Promise<string>((done, fail) => {
    execFile(process.execPath, [join(__dirname, 'program.cjs'), AWAY], (error, out) => (error ? fail(error) : done(out)));
  });
  expect((JSON.parse(said) as Ends[]).map(others)).toEqual([[], []]);
});

it('leaves this computer open, also to a request that is sent on', async () => {
  const at = `http://127.0.0.1:${portOf(server)}`;
  const post = { method: 'POST', body: 'a', headers: { authorization: 'me' } };
  seen.length = 0;
  const answers = [];
  for (const status of [301, 303, 307]) {
    const got = await fetch(`${at}/${status}/there`, post);
    answers.push([await got.text(), got.redirected, got.url === `${at}/there`]);
  }
  expect(answers).toEqual([['GET ', true, true], ['GET ', true, true], ['POST a', true, true]]);
  expect(seen).toEqual([
    'POST /301/there a me', 'GET /there  me',
    'POST /303/there a me', 'GET /there  me',
    'POST /307/there a me', 'POST /there a me'
  ]);
  const held = await fetch(new Request(`${at}/308/there`, post));
  expect(await held.text()).toBe('POST a');
  expect((await fetch(`${at}/302/there`, { redirect: 'manual' })).status).toBe(302);
  await expect(fetch(`${at}/302/there`, { redirect: 'error' })).rejects.toThrow();
  await expect(fetch(`${at}/302/302/302/there`).then((got) => got.text())).resolves.toBe('GET ');
  if (process.versions.bun) {
    for (const ask of [require('node-fetch'), require('undici').fetch]) {
      expect(await (await ask(`${at}/302/there`)).text()).toBe('GET ');
    }
  }
});
