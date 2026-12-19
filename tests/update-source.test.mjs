import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, '..');
const ownFeedUrl = 'https://github.com/Pingwave-id/tailremote/releases/latest/download/latest.json';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

test('update sources point at own repository, not upstream', () => {
  for (const rel of [
    'windows/host/updater/Updater.h',
    'ios/TailRemote/UpdateChecker.swift',
    'macos/Sources/TailRemote/Updater.swift',
  ]) {
    const source = readFileSync(join(repoRoot, rel), 'utf8');
    assert.ok(source.includes(ownFeedUrl), `${rel} must use the own-repo update feed`);
    assert.ok(!source.includes('updates.tailremote.com'), `${rel} must not use the upstream update feed`);
  }

  const linuxHeader = readFileSync(join(repoRoot, 'linux/src/host/tr_update.h'), 'utf8');
  assert.ok(linuxHeader.includes('Pingwave-id/tailremote'));
  assert.ok(!linuxHeader.includes('updates.tailremote.com'));

  const linuxUpdate = readFileSync(join(repoRoot, 'linux/src/host/tr_update.c'), 'utf8');
  assert.ok(!linuxUpdate.includes('LewisOrton'));
  assert.ok(!linuxUpdate.includes('dl.tailremote.com'));

  const generator = readFileSync(join(repoRoot, 'scripts/generate-latest-json.mjs'), 'utf8');
  assert.ok(generator.includes('Pingwave-id/tailremote'));
  assert.ok(!generator.includes('tailremote.com'));
});

test('generate-latest-json emits own-repo Windows and iOS release manifest', () => {
  const work = mkdtempSync(join(tmpdir(), 'tailremote-update-test-'));
  try {
    const artifacts = join(work, 'artifacts');
    mkdirSync(artifacts);
    const files = {
      'TailRemote-9.9.9-windows-x64-setup.exe': 'setup-bytes',
      'TailRemote-9.9.9-windows-x64.zip': 'zip-bytes',
      'TailRemote-9.9.9-signed.ipa': 'ipa-bytes',
    };
    for (const [name, body] of Object.entries(files)) writeFileSync(join(artifacts, name), body);
    const notesPath = join(work, 'notes.md');
    writeFileSync(notesPath, 'Own release notes');
    const outputPath = join(work, 'latest.json');

    execFileSync(process.execPath, [
      join(repoRoot, 'scripts/generate-latest-json.mjs'),
      '--version', '9.9.9',
      '--tag', 'v9.9.9',
      '--repo', 'Pingwave-id/tailremote',
      '--artifacts-dir', artifacts,
      '--notes-file', notesPath,
      '--output', outputPath,
    ], { cwd: repoRoot, stdio: 'pipe' });

    const manifest = JSON.parse(readFileSync(outputPath, 'utf8'));
    assert.equal(manifest.version, '9.9.9');
    assert.equal(manifest.notes, 'Own release notes');
    assert.deepEqual(Object.keys(manifest.platforms).sort(), ['ios', 'windows-x64', 'windows-x64-setup']);

    for (const [key, filename] of [
      ['windows-x64-setup', 'TailRemote-9.9.9-windows-x64-setup.exe'],
      ['windows-x64', 'TailRemote-9.9.9-windows-x64.zip'],
      ['ios', 'TailRemote-9.9.9-signed.ipa'],
    ]) {
      const platform = manifest.platforms[key];
      assert.equal(platform.version, '9.9.9');
      assert.deepEqual(platform.urls, [
        `https://github.com/Pingwave-id/tailremote/releases/download/v9.9.9/${filename}`,
      ]);
      assert.equal(platform.sha256, sha256(files[filename]));
    }

    assert.ok(!JSON.stringify(manifest).includes('tailremote.com'));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('generate-latest-json accepts numeric-base artifact names for prerelease versions', () => {
  const work = mkdtempSync(join(tmpdir(), 'tailremote-update-prerelease-test-'));
  try {
    const artifacts = join(work, 'artifacts');
    mkdirSync(artifacts);
    const files = {
      'TailRemote-9.9.9-windows-x64-setup.exe': 'setup-bytes',
      'TailRemote-9.9.9-windows-x64.zip': 'zip-bytes',
    };
    for (const [name, body] of Object.entries(files)) writeFileSync(join(artifacts, name), body);
    const outputPath = join(work, 'latest.json');

    execFileSync(process.execPath, [
      join(repoRoot, 'scripts/generate-latest-json.mjs'),
      '--version', '9.9.9-beta1',
      '--tag', 'v9.9.9-beta1',
      '--repo', 'Pingwave-id/tailremote',
      '--artifacts-dir', artifacts,
      '--output', outputPath,
    ], { cwd: repoRoot, stdio: 'pipe' });

    const manifest = JSON.parse(readFileSync(outputPath, 'utf8'));
    assert.equal(manifest.version, '9.9.9-beta1');
    assert.deepEqual(Object.keys(manifest.platforms).sort(), ['windows-x64', 'windows-x64-setup']);
    assert.deepEqual(manifest.platforms['windows-x64'].urls, [
      'https://github.com/Pingwave-id/tailremote/releases/download/v9.9.9-beta1/TailRemote-9.9.9-windows-x64.zip',
    ]);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});
