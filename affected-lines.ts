import { patchCoordinates } from '@mattbusel/throng-review/coordinates';
import { spawnSync } from 'node:child_process';

// Use the same endpoints as the job, including the empty-tree fallback.
// Return undefined if a coverage check cannot rely on a complete result.
export function affectedLines(base: string, head: string): string | undefined {
  if (!base || !head) return;
  const diff = spawnSync(
    'git',
    [
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--find-renames',
      '--diff-filter=AMR',
      '--numstat',
      '-z',
      '--unified=0',
      '--end-of-options',
      base,
      head,
      '--',
    ],
    {
      encoding: 'utf8',
      env: { ...process.env, GIT_NO_LAZY_FETCH: '1' },
      maxBuffer: 1024 * 1024,
      timeout: 15000,
    },
  );
  if (diff.error || diff.status !== 0) return;
  if (!diff.stdout) return '{}';

  const [stats, patch] = diff.stdout.split('\0\0');
  if (!patch || stats.includes('\uFFFD')) return;
  const fields = stats.split('\0');
  const files = patch.split(/^diff --git /m).slice(1);
  const ranges: Record<string, [number, number][]> = Object.create(null);
  let file = 0;
  for (let i = 0; i < fields.length; i++) {
    const match = /^(\d+|-)\t(?:\d+|-)\t([\s\S]*)$/.exec(fields[i]);
    if (!match || file >= files.length) return;
    const body = files[file++];
    // Git's -z rename entry contains two additional fields: old and new paths.
    const path = match[2] || fields[(i += 2)];
    if (!path) return;
    if (match[1] === '-') continue;

    const lines: [number, number][] = [];
    let added = 0;
    for (const row of patchCoordinates(body)) {
      if (row.type !== 'added') continue;
      const last = lines.at(-1);
      if (last && last[1] + 1 === row.newLine) last[1]++;
      else lines.push([row.newLine, row.newLine]);
      added++;
    }
    if (added !== Number(match[1])) return;
    if (added) ranges[path] = lines;
  }
  if (file !== files.length) return;
  const result = JSON.stringify(ranges);
  return Buffer.byteLength(result) <= 64 * 1024 ? result : undefined;
}
