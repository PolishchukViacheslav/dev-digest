import { describe, it, expect } from 'vitest';
import {
  byteCompare,
  parseComposeServices,
  parseGoMod,
  parseMakefileTargets,
  parsePackageJson,
  parsePyproject,
  parseRequirements,
  readmeFirstSection,
} from '../src/modules/onboarding/domain/manifests.js';

describe('onboarding manifest parsers', () => {
  it('package.json: scripts and byte-sorted dependency names; invalid JSON → null', () => {
    const r = parsePackageJson(
      JSON.stringify({
        scripts: { test: 'vitest', dev: 'tsx watch', bad: 3 },
        dependencies: { zod: '1', fastify: '5' },
        devDependencies: { vitest: '2', fastify: '5' },
      }),
    );
    expect(r?.scripts.map((s) => s.name)).toEqual(['dev', 'test']);
    expect(r?.dependencies).toEqual(['fastify', 'vitest', 'zod']);
    expect(parsePackageJson('{nope')).toBeNull();
    expect(parsePackageJson('[]')).toBeNull();
  });

  it('go.mod require paths (block and single line) and requirements.txt names', () => {
    const mod = `module x\n\nrequire github.com/a/b v1.0.0\nrequire (\n  github.com/c/d v2.0.0 // indirect\n  golang.org/x/y v0.1.0\n)\n`;
    expect(parseGoMod(mod)).toEqual(['github.com/a/b', 'github.com/c/d', 'golang.org/x/y']);
    const req = `# c\nflask==2.0\n-r other.txt\nrequests>=2 ; python_version>'3'\ngit+https://x/y.git\nnumpy\n`;
    expect(parseRequirements(req)).toEqual(['flask', 'numpy', 'requests']);
  });

  it('pyproject.toml: [project] dependencies (multi-line, extras) and poetry dependencies', () => {
    const toml = [
      '[build-system]',
      'requires = ["setuptools"]',
      '[project]',
      'name = "x"',
      'dependencies = [',
      '  "fastapi[all]>=0.1",',
      "  'pydantic',  # note",
      ']',
      'optional = ["no"]',
      '[tool.poetry.dependencies]',
      'python = "^3.11"',
      'httpx = "^0.27"',
      '[tool.other]',
      'dependencies = ["ignored"]',
    ].join('\n');
    expect(parsePyproject(toml)).toEqual(['fastapi', 'httpx', 'pydantic']);
    expect(parsePyproject('[project]\ndependencies = ["a", "b"]\n')).toEqual(['a', 'b']);
  });

  it('compose services at the first child indent, Makefile targets, README first section', () => {
    expect(
      parseComposeServices('name: x\nservices:\n    db:\n      image: p\n    api:\n      ports: []\nvolumes:\n  v: {}\n'),
    ).toEqual(['db', 'api']);
    expect(parseComposeServices('version: 3\n')).toEqual([]);
    const make = '.PHONY: build\nCC := gcc\nbuild: dep\n\tgo build\n%.o: %.c\n\tcc\ntest lint:\n\ttrue\nbuild:\n';
    expect(parseMakefileTargets(make)).toEqual(['build', 'test', 'lint']);
    const readme = '# Title\nintro\n```\n## not a heading\n```\n## Install\nrest\n';
    expect(readmeFirstSection(readme)).toBe('# Title\nintro\n```\n## not a heading\n```');
    expect(readmeFirstSection('x'.repeat(5000))?.length).toBe(2000);
    expect(readmeFirstSection('')).toBeNull();
  });

  it('byteCompare is code point order, not locale order', () => {
    expect(byteCompare('B', 'a')).toBeLessThan(0);
    expect(byteCompare('a', 'ab')).toBeLessThan(0);
    expect(byteCompare('￿', '\u{1F600}')).toBeLessThan(0);
    expect(byteCompare('x', 'x')).toBe(0);
  });
});
