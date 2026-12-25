import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ROOT = path.resolve(import.meta.dirname, '..');
const SKIP = new Set(['.git', 'node_modules']);

export function toPosix(p) {
  return p.split(path.sep).join('/');
}

export function createContext(root = ROOT) {
  const abs = (rel) => path.join(root, ...rel.split('/'));

  function exists(rel) {
    return fs.existsSync(abs(rel));
  }

  function read(rel) {
    return fs.readFileSync(abs(rel), 'utf8');
  }

  function json(rel) {
    return JSON.parse(read(rel));
  }

  function listEntries(rel = '') {
    const dir = rel ? abs(rel) : root;
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => !SKIP.has(e.name))
      .map((e) => ({
        name: e.name,
        isDir: e.isDirectory(),
        isFile: e.isFile(),
        path: rel ? `${rel}/${e.name}` : e.name,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  function files(rel = '') {
    const out = [];
    const walk = (r) => {
      for (const e of listEntries(r)) {
        if (e.isDir) walk(e.path);
        else if (e.isFile) out.push(e.path);
      }
    };
    const base = rel ? abs(rel) : root;
    if (!fs.existsSync(base)) return out;
    if (fs.statSync(base).isFile()) return [rel];
    walk(rel);
    return out.sort();
  }

  function bytes(rel) {
    return fs.readFileSync(abs(rel));
  }

  return { root, abs, exists, read, json, listEntries, files, bytes };
}

const DIGEST_ROOTS = [
  'package.json',
  '.gitignore',
  '.github',
  'rules',
  'articles',
  'checks',
  'scripts',
  'lib',
  'tests',
  'lessons.jsonl',
  'exceptions.json',
  'DECISIONS.tsv',
];

export function sourceDigest(ctx) {
  const list = [];
  for (const r of DIGEST_ROOTS) {
    if (!ctx.exists(r)) continue;
    const stat = fs.statSync(ctx.abs(r));
    if (stat.isDirectory()) list.push(...ctx.files(r));
    else list.push(r);
  }
  const h = crypto.createHash('sha256');
  for (const rel of list.sort()) {
    h.update(rel);
    h.update('\0');
    h.update(fs.readFileSync(ctx.abs(rel)));
    h.update('\0');
  }
  return h.digest('hex');
}
