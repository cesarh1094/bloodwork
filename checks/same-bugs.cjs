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
const isOurs = (node, name) =>
  t.isLogicalExpression(node) && isCall(node.right, name);
/** The numbers in `__on===7`, `__on>=3&&__on<=5` or `__on===3||__on===7`, as a test for one number. */
const isOn = (node, id) => {
  if (t.isLogicalExpression(node)) {
    const [left, right] = [isOn(node.left, id), isOn(node.right, id)];
    return node.operator === '&&' ? left && right : left || right;
  }
  const { value } = node.right;
  return { '===': id === value, '>=': id >= value, '<=': id <= value }[
    node.operator
  ];
};
/** Ours reads `__on===7&&__act()` with `__was===7` inside, Stryker's `stryMutAct_9fa48("7")`. Says whether this bug is on there, or nothing for other code. */
const picks = (test, id) => {
  if (isOurs(test, '__act')) {
    return isOn(test.left, Number(id));
  }
  if (t.isBinaryExpression(test) && ['__on', '__was'].includes(test.left.name)) {
    return isOn(test, Number(id));
  }
  return isCall(test, 'stryMutAct_9fa48')
    ? String(test.arguments[0].value) === id
    : undefined;
};
const HELPERS = ['__cov', '__look', '__around'];
const covers = (node) =>
  HELPERS.some((name) => isOurs(node, name)) || isCall(node, 'stryCov_9fa48');

function withBug(ast, id) {
  const copy = t.cloneNode(ast, true, true);
  const choose = (path) => {
    const isPicked = picks(path.node.test, id);
    if (isPicked === undefined) {
      return false;
    }
    path.replaceWith(isPicked ? path.node.consequent : path.node.alternate);
    return true;
  };
  traverse(copy, {
    ConditionalExpression: (path) => void choose(path),
    IfStatement: {
      enter: (path) => void choose(path),
      /** Ours leaves the block and makes its condition `(it, false)`. */
      exit(path) {
        const { test } = path.node;
        if (t.isSequenceExpression(test) && t.isBooleanLiteral(test.expressions.at(-1), { value: false })) {
          path.node.test = test.expressions[0];
          path.node.consequent = t.blockStatement([]);
        }
      }
    },
    SequenceExpression(path) {
      const rest = path.node.expressions.filter((each) => !covers(each));
      if (rest.length < path.node.expressions.length) {
        path.replaceWith(rest.length > 1 ? t.sequenceExpression(rest) : rest[0]);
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
