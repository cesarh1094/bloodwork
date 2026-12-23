const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const babel = require('@babel/core');
const generate = require('@babel/generator');

const { types: t, traverse, parseSync } = babel;
const FILES = process.argv.slice(2);
const bloodwork = resolve(__dirname, '../build/bloodwork');
const root = `${process.cwd()}/`;

/** Plants bugs in the given files with Stryker and with bloodwork. The bugs and the changed programs must be the same. */
async function plantBoth() {
  const { Instrumenter } = await import('@stryker-mutator/instrumenter');
  const silent = () => undefined;
  const logger = {
    debug: silent,
    info: silent,
    warn: silent,
    isDebugEnabled: () => false
  };
  const files = FILES.map((name) => ({
    name: root + name,
    mutate: true,
    content: readFileSync(root + name, 'utf8')
  }));
  const result = await new Instrumenter(logger).instrument(files, {
    plugins: null,
    excludedMutations: [],
    ignorers: []
  });
  const theirs = {
    sources: Object.fromEntries(
      result.files.map(({ name, content }) => [name, content])
    ),
    mutants: result.mutants.map(({ id, fileName, mutatorName, location }) => ({
      id,
      file: fileName,
      mutator: mutatorName,
      location
    }))
  };
  const ours = JSON.parse(
    execFileSync(bloodwork, ['plant', ...FILES], { maxBuffer: 1 << 30 })
  );
  return [theirs, ours];
}

const parse = (code) =>
  parseSync(code, {
    babelrc: false,
    configFile: false,
    parserOpts: { plugins: ['typescript', 'decorators-legacy'] }
  });
const print = (node) => {
  t.traverseFast(node, (each) => {
    delete each.extra;
    if (t.isVariableDeclarator(each)) {
      delete each.id.typeAnnotation;
    }
    if (each.type === 'TemplateElement') {
      each.value = { raw: each.value.raw };
    }
  });
  return generate.default(node, { comments: false, compact: true }).code;
};
const isCall = (node, name) =>
  t.isCallExpression(node) && t.isIdentifier(node.callee, { name });
const ACTIVE = ['__act', 'stryMutAct_9fa48'];
const COVER = ['__cov', 'stryCov_9fa48'];
const picks = (test) =>
  ACTIVE.some((name) => isCall(test, name))
    ? String(test.arguments[0].value)
    : undefined;
const covers = (node) => COVER.some((name) => isCall(node, name));

function withBug(ast, id) {
  const copy = t.cloneNode(ast, true, true);
  const choose = (path) => {
    const wanted = picks(path.node.test);
    if (wanted === undefined) {
      return false;
    }
    path.replaceWith(
      wanted === id ? path.node.consequent : path.node.alternate
    );
    return true;
  };
  traverse(copy, {
    ConditionalExpression: (path) => void choose(path),
    IfStatement: (path) => void choose(path),
    SequenceExpression(path) {
      if (covers(path.node.expressions[0])) {
        path.replaceWith(path.node.expressions[1]);
      }
    },
    ExpressionStatement(path) {
      if (covers(path.node.expression)) {
        path.remove();
      }
    },
    FunctionDeclaration(path) {
      if (/_9fa48$/.test(path.node.id?.name)) {
        path.remove();
      }
    }
  });
  copy.program.body = copy.program.body.filter(
    (node) => !/stryNS_9fa48/.test(node.expression?.callee?.name)
  );
  return print(copy);
}

plantBoth().then(([theirs, ours]) => {
  const wrong = [];
  const spot = ({ file, mutator, location }) =>
    JSON.stringify([
      file.replace(root, ''),
      mutator,
      location.start.line,
      location.start.column,
      location.end.line,
      location.end.column
    ]);
  for (let i = 0; i < theirs.mutants.length || i < ours.mutants.length; i++) {
    const [a, b] = [theirs.mutants[i], ours.mutants[i]];
    if (!a || !b || a.id !== b.id || spot(a) !== spot(b)) {
      wrong.push(`${i}: ${a && spot(a)} is not ${b && spot(b)}`);
      if (wrong.length > 20) {
        break;
      }
    }
  }
  let programs = 0;
  if (!wrong.length) {
    for (const [file, code] of Object.entries(theirs.sources)) {
      const name = file.replace(root, '');
      const ids = ours.mutants.flatMap((m) => (m.file === name ? [m.id] : []));
      if (!ids.length) {
        continue;
      }
      const mine = parse(ours.sources[name]);
      const reference = parse(code);
      const step = Math.max(1, Math.floor(ids.length / 25));
      for (const id of ['none', ...ids.filter((_, i) => i % step === 0)]) {
        programs += 1;
              const [a, b] = [withBug(reference, id), withBug(mine, id)];
        if (a !== b) {
          const at = [...a].findIndex((char, i) => char !== b[i]);
          wrong.push(
            `${name} bug ${id}\n  Stryker ${a.slice(
              at - 60,
              at + 80
            )}\n  Blood   ${b.slice(at - 60, at + 80)}`
          );
        }
      }
    }
  }
  console.log(wrong.slice(0, 20).join('\n'));
  console.log(
    `${ours.mutants.length} bugs, ${programs} changed programs compared, ${wrong.length} differ`
  );
  process.exitCode = wrong.length ? 1 : 0;
});
