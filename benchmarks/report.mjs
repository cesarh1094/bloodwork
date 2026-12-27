// node report.mjs <folder with the files of the GitHub runs> <link to each run>   writes the numbers into README.md and draws the chart
import { globSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, ...links] = process.argv.slice(2);
const here = import.meta.dirname;
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

const CASES = {
  'many-files': ['Many files', '400 test files'],
  'module-graph': ['Many modules', '1,000 modules, 40 test files'],
  barrel: ['Big index files', '3,200 modules, 20 test files'],
  backend: ['Backend', '16 test files, with Express'],
  startup: ['Small project', '5 test files'],
  'minimal-node': ['Tiny project', '2 test files']
};
const APART = [
  ['bloodwork', 'bloodwork'],
  ['rstest-vmForks', 'Rstest vmForks'],
  ['rstest', 'Rstest'],
  ['vitest-vmForks', 'Vitest vmForks'],
  ['vitest', 'Vitest'],
  ['jest', 'Jest + SWC']
];
const SHARED = [
  ['bloodwork', 'bloodwork'],
  ['rstest-shared', 'Rstest, nothing kept apart'],
  ['vitest-shared', 'Vitest, nothing kept apart']
];

const records = Object.fromEntries(
  globSync('**/result.json', { cwd: folder }).map((path) => {
    const record = read(join(folder, path));
    if (record.status !== 'completed') {
      throw Error(`${path} is ${record.status}`);
    }
    return [record.plan[0].item.id, record];
  })
);
const value = (id, tool, condition, memory = false) => {
  const samples = records[id][memory ? 'memorySamples' : 'samples'].filter(
    (s) => s.framework === tool && s.condition === condition && s.phase === 'timed'
  );
  return middle(samples.map((s) => (memory ? s.memoryBytes / 2 ** 20 : s.wallMs / 1000)));
};

const seconds = (n) => (n >= 9.95 ? n.toFixed(1) : n.toFixed(2));
const table = (head, rows) =>
  [head, head.map((_, i) => (i ? '---:' : '---')), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n');
const best = (numbers, show) => numbers.map((n) => (n === Math.min(...numbers) ? `**${show(n)}**` : show(n)));
const grid = (tools, condition, memory) =>
  table(
    [memory ? 'MB' : 'Seconds', ...tools.map(([, name]) => name)],
    Object.entries(CASES).map(([id, [name]]) => [
      name,
      ...best(tools.map(([tool]) => value(id, tool, condition, memory)), memory ? (n) => n.toFixed(0) : seconds)
    ])
  );

const own = (what) => read(globSync(`**/${what}.json`, { cwd: folder }).map((path) => join(folder, path))[0]);
const names = { bloodwork: 'bloodwork', vitest: 'Vitest', rstest: 'Rstest', stryker: 'Stryker' };
const nice = (name) => name.replace(/^\w+/, (word) => names[word]).replace('files not kept apart', 'nothing kept apart').replace('vitest', 'Vitest');
const race = (what) => {
  const { results } = own(what);
  const all = results[0].passed;
  return table(
    ['', 'First run', 'Second run', 'Processor time', 'Passed'],
    results.map((r) => [nice(r.name), `${seconds(r.firstMiddle)} s`, `${seconds(r.againMiddle)} s`, `${r.processorMiddle.toFixed(1)} s`, r.passed === all ? all : `${r.passed}, ${all - r.passed} fail`])
  );
};
const bugs = own('bugs').results;
const clock = (s) => (s < 100 ? `${s.toFixed(0)} s` : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`);

const any = Object.values(records)[0];
const parts = {
  machine: `Measured on ${any.startedAt.slice(0, 10)} on GitHub's Macs (${any.host.cpu}, ${any.host.parallelism} processors), Node ${any.host.node.slice(1)}. Raw numbers: ${links.map((link, i) => `[run ${i + 1}](${link})`).join(', ')}. bloodwork ${any.versions.bloodwork}, Rstest ${any.versions.rstest}, Vitest ${any.versions.vitest}, Jest ${any.versions.jest}.`,
  own: `This and the next two ran on GitHub's Linux machines (${own('library').machine.split(', ').at(-1)}), with Vitest ${own('library').versions.vitest}, fast-check ${own('library').versions['fast-check']} and Stryker ${own('library').versions['@stryker-mutator/core']}.`,
  cold: grid(APART, 'cold'),
  warm: grid(APART, 'warm'),
  memory: grid(APART, 'cold', true),
  shared: grid(SHARED, 'cold'),
  library: race('library'),
  random: race('random'),
  bugs: [
    table(['', 'Time', 'Bugs', 'Caught'], bugs.results.map((r) => [nice(r.name), clock(r.firstMiddle), r.bugs, r.caught])),
    `Both tried ${bugs.triedByBoth.toLocaleString('en')} of the same bugs, and gave the same answer for ${bugs.sameAnswer.toLocaleString('en')} of them.`
  ].join('\n\n')
};
const page = join(here, 'README.md');
writeFileSync(
  page,
  Object.entries(parts).reduce(
    (text, [name, body]) => text.replace(new RegExp(`(<!-- ${name} -->\n)[^]*?(<!-- end -->)`), (_, open, close) => `${open}${body}\n${close}`),
    readFileSync(page, 'utf8')
  )
);

const LOOKS = {
  light: { back: '#ffffff', ink: '#191919', soft: '#666666', ours: '#257de0', other: '#c4c8ce' },
  dark: { back: '#0d1117', ink: '#efefef', soft: '#9c9c9c', ours: '#338ced', other: '#4a5059' }
};
const [WIDE, HIGH, LEFT, BAR] = [400, 212, 112, 200];
for (const [look, c] of Object.entries(LOOKS)) {
  const panels = Object.entries(CASES).map(([id, [name, about]], i) => {
    const numbers = APART.map(([tool]) => value(id, tool, 'cold'));
    const rows = APART.map(([tool, label], row) => {
      const y = 58 + row * 23;
      const width = Math.max(3, (numbers[row] / Math.max(...numbers)) * BAR);
      const ours = tool === 'bloodwork';
      const weight = ours ? ' font-weight="600"' : '';
      return [
        `<text x="${LEFT - 8}" y="${y + 11}" text-anchor="end" fill="${ours ? c.ink : c.soft}"${weight}>${label}</text>`,
        `<path d="M${LEFT} ${y}h${width - 3}q3 0 3 3v9q0 3 -3 3h-${width - 3}z" fill="${ours ? c.ours : c.other}"/>`,
        `<text x="${LEFT + width + 7}" y="${y + 11}" fill="${ours ? c.ink : c.soft}"${weight}>${seconds(numbers[row])} s</text>`
      ].join('');
    });
    return `<g transform="translate(${(i % 2) * WIDE + 16} ${Math.floor(i / 2) * HIGH + 8})"><text y="22" font-size="15" font-weight="600" fill="${c.ink}">${name}</text><text y="42" fill="${c.soft}">${about}</text>${rows.join('')}</g>`;
  });
  const [w, h] = [WIDE * 2 + 16, HIGH * 3 + 8];
  writeFileSync(
    join(here, `speed-${look}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" font-size="12.5"><rect width="${w}" height="${h}" rx="8" fill="${c.back}"/>${panels.join('')}</svg>\n`
  );
}
