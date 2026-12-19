import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('reports only changed head lines for the selected merge group commits', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'nx-affected-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const write = (name, data) => writeFileSync(join(cwd, name), data);
  git('init', '-q');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'user.name', 'Fixture');
  git('config', 'commit.gpgsign', 'false');
  function commit() {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  }
  write('old', 'original\nkeep this line\nkeep this too\nend');
  write('deleted', 'remove');
  const base = commit();
  renameSync(join(cwd, 'old'), join(cwd, 'new file'));
  write('new file', '++code\nkeep this line\nkeep this too\nend\nextra');
  write('binary', Buffer.from([0, 1]));
  rmSync(join(cwd, 'deleted'));
  const head = commit();

  const run = (include) => {
    const output = join(cwd, '.git', 'outputs');
    writeFileSync(output, '');
    const log = execFileSync(
      process.execPath,
      [fileURLToPath(new URL('../dist/nx-set-shas.js', import.meta.url))],
      {
        cwd,
        encoding: 'utf8',
        env: {
          PATH: process.env.PATH,
          GITHUB_OUTPUT: output,
          GITHUB_REPOSITORY: 'fixture/repo',
          GITHUB_EVENT_NAME: 'merge_group',
          'INPUT_WORKING-DIRECTORY': '.',
          'INPUT_USE-PREVIOUS-MERGE-GROUP-COMMIT': 'true',
          'INPUT_SET-ENVIRONMENT-VARIABLES-FOR-JOB': 'false',
          'INPUT_ERROR-ON-NO-SUCCESSFUL-WORKFLOW': 'false',
          'INPUT_INCLUDE-AFFECTED-LINES': include,
        },
      },
    );
    assert.doesNotMatch(log, /\+\+code/);
    return readFileSync(output, 'utf8');
  };
  assert.doesNotMatch(run('false'), /affected-lines/);
  const result = run('true');
  assert.ok(result.includes(base));
  assert.ok(result.includes(head));
  assert.match(result, /affected-lines/);
  assert.deepEqual(JSON.parse(result.split(/\r?\n/).find((line) => line.startsWith('{'))), {
    'new file': [
      [1, 1],
      [4, 5],
    ],
  });

  write('large', 'x'.repeat(1024 * 1024));
  const nextHead = commit();
  const limited = run('true');
  assert.ok(limited.includes(nextHead));
  assert.doesNotMatch(limited, /affected-lines/);
});
