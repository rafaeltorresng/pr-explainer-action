const { describe, expect, test } = require('bun:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { PROVIDERS } = require('../src/config');
const site = require('../site/workflow');

const read = (path) => readFileSync(join(__dirname, '..', path), 'utf8');
const readme = read('README.md');
const action = Bun.YAML.parse(read('action.yml'));

const inputRows = readme.slice(readme.indexOf('## Inputs'), readme.indexOf('## Outputs')).split('\n');

describe('documentation matches the code', () => {
  test('README and landing page show the same workflow, and it is valid', () => {
    expect(readme).toContain(`\`\`\`yaml\n${site.workflow()}\`\`\``);
    const parsed = Bun.YAML.parse(site.workflow());
    const { jobs } = parsed;
    // YAML 1.1 reads the key "on" as true.
    expect(Object.keys(parsed.on ?? parsed.true)).toEqual(['pull_request_target', 'issue_comment']);
    const inputs = jobs.explain.steps[1].with;
    expect(Object.keys(inputs).every((name) => name in action.inputs)).toBe(true);
  });

  test('every input is documented with its default, and every output is listed', () => {
    for (const [name, { default: value }] of Object.entries(action.inputs)) {
      const row = inputRows.find((line) => line.startsWith(`| \`${name}\` |`));
      expect(row, name).toBeDefined();
      expect(row.split('|')[2].trim(), name).toBe(value ? `\`${value}\`` : '');
    }
    for (const name of Object.keys(action.outputs)) expect(readme, name).toContain(`\`${name}\``);
  });

  test('providers and their default models are the ones in the code', () => {
    for (const { id, defaultModel } of Object.values(PROVIDERS)) {
      expect(readme).toMatch(new RegExp(`\\| \`${id}\`[^|]*\\| \`${defaultModel}\` \\|`));
    }
    expect(site.PROVIDERS.map(([id]) => id).sort()).toEqual(Object.keys(PROVIDERS).sort());
  });
});
