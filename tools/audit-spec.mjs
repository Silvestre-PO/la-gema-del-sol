// Auditoría de coherencia spec: requirements <-> design <-> tasks <-> tests.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SPEC = '.kiro/specs/la-gema-del-sol/';
const req = readFileSync(SPEC + 'requirements.md', 'utf8');
const des = readFileSync(SPEC + 'design.md', 'utf8');
const tas = readFileSync(SPEC + 'tasks.md', 'utf8');

function walk(dir, acc = []) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === '.git' || e === 'dist' || e === '.tsbuild') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (p.endsWith('.test.ts')) acc.push(p);
  }
  return acc;
}

const reqs = [...req.matchAll(/### Requisito (\d+)/g)].map((m) => +m[1]);
const props = [...new Set([...des.matchAll(/Property (\d+)/g)].map((m) => +m[1]))].sort((a, b) => a - b);
const propsInTasks = [...new Set([...tas.matchAll(/Property (\d+)/g)].map((m) => +m[1]))].sort((a, b) => a - b);

const testFiles = walk('.');
const propsInTests = new Set();
for (const f of testFiles) {
  const c = readFileSync(f, 'utf8');
  for (const m of c.matchAll(/Property (\d+)/g)) propsInTests.add(+m[1]);
}

const reqRefs = new Set();
for (const m of tas.matchAll(/_Requirements: ([^_]+)_/g)) {
  for (const part of m[1].split(',')) {
    const n = parseInt(part.trim(), 10);
    if (!Number.isNaN(n)) reqRefs.add(n);
  }
}

const leafTasks = [...tas.matchAll(/^\s+- \[([x ~])\](\*?) (\d+\.\d+)/gm)];
const done = leafTasks.filter((t) => t[1] === 'x').length;
const optional = leafTasks.filter((t) => t[2] === '*').length;

console.log('=== COBERTURA ===');
console.log(`Requisitos definidos:        ${reqs.length}`);
console.log(`Requisitos referenciados:    ${reqRefs.size}`);
console.log(`Sin tarea asociada:          ${reqs.filter((r) => !reqRefs.has(r)).join(',') || 'ninguno'}`);
console.log('');
console.log(`Properties en design:        ${props.length}`);
console.log(`Properties en tasks:         ${propsInTasks.length}`);
console.log(`Properties con test real:    ${propsInTests.size}`);
console.log(`Properties SIN test:         ${props.filter((p) => !propsInTests.has(p)).join(',') || 'ninguna'}`);
console.log('');
console.log('=== TAREAS ===');
console.log(`Tareas hoja:                 ${leafTasks.length}`);
console.log(`Completadas:                 ${done}`);
console.log(`Opcionales:                  ${optional}`);
console.log(`Pendientes:                  ${leafTasks.length - done}`);
console.log(`Archivos de test:            ${testFiles.length}`);
