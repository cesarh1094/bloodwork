const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const vm = require('node:vm');
const babel = require('@babel/core');
const ts = require('typescript');

/** Translates the given files with TypeScript and with bloodwork, and compares what each file imports and exports. */
const FILES = process.argv.slice(2);
const bloodwork = resolve(__dirname, '../build/bloodwork');
const REFUSED = 'throw new SyntaxError(';

const textOf = (node) =>
  node.value ?? node.quasis?.[0].value.cooked ?? '(computed)';
const name = (node) => node?.name ?? node?.value;
function face(code) {
  const requires = [];
  const exported = new Set();
  const ast = babel.parseSync(code, {
    babelrc: false,
    configFile: false,
    sourceType: 'unambiguous',
    parserOpts: {
      allowAwaitOutsideFunction: true,
      allowReturnOutsideFunction: true
    }
  });
  babel.traverse(ast, {
    CallExpression({ node, parentPath }) {
      const { callee, arguments: args } = node;
      if (callee.name === 'require' && args[0].name !== 'name') {
        requires.push(textOf(args[0]));
      }
      if (callee.name === '__need') {
        requires.push(textOf(args[1]));
      }
      if (
        callee.object?.name === 'Promise' &&
        callee.property.name === 'resolve' &&
        args.length &&
        /\.then\(\(name\) => __(star|load)/.test(
          code.slice(node.end, parentPath.parent.end)
        )
      ) {
        requires.push(textOf(args[0]));
      }
      if (
        callee.property?.name === 'defineProperty' &&
        args[0].name === 'exports'
      ) {
        exported.add(args[1].value);
      }
      if (callee.name === '__pass') {
        args[3].properties.forEach(({ key }) => exported.add(name(key)));
      }
      if (callee.name === '__index') {
        for (const { elements } of args[2].body.elements) {
          requires.push(textOf(elements[0]));
          elements[2].properties.forEach(({ key }) => exported.add(name(key)));
        }
      }
    },
    AssignmentExpression({ node: { left } }) {
      if (left.object?.name === 'exports') {
        exported.add(name(left.property));
      }
    }
  });
  return JSON.stringify([requires.sort(), [...exported].sort()]);
}

const count = { same: 0, refused: 0, different: 0 };
const note = (kind, file, why) => {
  count[kind] += 1;
  if (why) {
    console.log(`${kind} ${file}: ${why}`);
  }
};
const outputs = execFileSync(bloodwork, ['js', ...FILES], {
  encoding: 'utf8',
  maxBuffer: 1 << 30
})
  .trim()
  .split('\n')
  .map(JSON.parse);
FILES.forEach((file, i) => {
  const ours = outputs[i];
  const source = readFileSync(file, 'utf8');
  if (ours.startsWith(REFUSED)) {
    return note('refused', file, ours.slice(REFUSED.length + 1, -3));
  }
  try {
    new vm.Script(`(function () {${ours}\n})`);
  } catch (error) {
    return note('different', file, error.message);
  }
  if (ours.split('\n').length !== source.split('\n').length) {
    return note('different', file, 'its lines moved');
  }
  const theirs = ts.transpileModule(source, {
    fileName: file,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ESNext,
      esModuleInterop: true
    }
  }).outputText;
  const [a, b] = [face(theirs), face(ours)];
  return a === b
    ? note('same')
    : note('different', file, `\n  TypeScript ${a}\n  bloodwork  ${b}`);
});
console.log(count);
process.exitCode = count.different ? 1 : 0;
