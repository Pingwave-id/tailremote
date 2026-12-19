#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const name = key.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      args[name] = next;
      i++;
    } else {
      args[name] = true;
    }
  }
  return args;
}

function sha256File(filePath) {
  const hash = createHash('sha256');
  hash.update(readFileSync(filePath));
  return hash.digest('hex');
}

const args = parseArgs(process.argv);
const version = String(args.version || '').replace(/^v/, '');
const tag = args.tag || `v${version}`;
const repo = args.repo || process.env.GITHUB_REPOSITORY || 'Pingwave-id/tailremote';
const artifactsDir = args['artifacts-dir'] || 'release-artifacts';
const r2Base = typeof args['r2-base'] === 'string' ? args['r2-base'].replace(/\/+$/, '') : '';
const outputPath = args.output || 'latest.json';
const notes = (typeof args.notes === 'string' && args.notes.trim()) ||
  (typeof args['notes-file'] === 'string' && existsSync(args['notes-file'])
    ? readFileSync(args['notes-file'], 'utf8').trim() : '') ||
  `TailRemote ${version}`;

if (!version) {
  console.error('Usage: generate-latest-json.mjs --version <x.y.z> --artifacts-dir <dir> [--repo <owner/repo>] [--output <path>]');
  process.exit(1);
}

const files = existsSync(artifactsDir) ? readdirSync(artifactsDir) : [];

// Prerelease tags (e.g. 2.3.0-beta1) keep the full version in the manifest,
// but Windows artifacts are named with the numeric base version (2.3.0).
const fileVersion = version.replace(/-.*$/, '');
const named = (suffix) => (f) =>
  f === `TailRemote-${version}-${suffix}` || f === `TailRemote-${fileVersion}-${suffix}`;

const matchers = [
  ['macos-arm64', named('arm64.zip')],
  ['windows-x64-setup', named('windows-x64-setup.exe')],
  ['windows-x64', named('windows-x64.zip')],
  ['ios', named('signed.ipa')],
  ['linux-arch-x86_64', (f) => /^tailremote-.*\.pkg\.tar\.zst$/.test(f)],
];

const platforms = {};
for (const [platformKey, match] of matchers) {
  const filename = files.find(match);
  if (!filename) continue;
  const fullPath = join(artifactsDir, filename);
  const urls = [`https://github.com/${repo}/releases/download/${tag}/${filename}`];
  if (r2Base) urls.push(`${r2Base}/${tag}/${filename}`);
  platforms[platformKey] = {
    version,
    urls,
    sha256: sha256File(fullPath),
  };
}

if (Object.keys(platforms).length === 0) {
  throw new Error(`No release artifacts for v${version} found in ${artifactsDir}`);
}

let notesI18n = undefined;
if (args['notes-i18n-file'] && existsSync(args['notes-i18n-file'])) {
  notesI18n = JSON.parse(readFileSync(args['notes-i18n-file'], 'utf8'));
}

const manifest = {
  version,
  pubDate: new Date().toISOString().slice(0, 10),
  notes,
  ...(notesI18n ? { notesI18n } : {}),
  platforms,
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`Generated ${outputPath} for v${version} with platforms: ${Object.keys(platforms).join(', ')}`);
