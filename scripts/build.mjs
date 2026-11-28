import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
const files = ['catalog.json', 'index.html', 'style.css', 'app.js', 'admin.js', 'watch-core.js', 'watch.js', 'feedback.js'];
const inputs = await Promise.all(files.map(name => readFile(new URL('../src/' + name, import.meta.url), 'utf8')));
const allowedHosts = new Set(['youtu.be','youtube.com','www.youtube.com','drive.google.com']);
for (const group of JSON.parse(inputs[0])) {
  if (!/^[a-z0-9-]+$/.test(group.id)) throw new Error('Identificador de módulo inválido.');
  for (const lesson of group.lessons) {
    const url = new URL(lesson.url);
    if (url.protocol !== 'https:' || !allowedHosts.has(url.hostname) ||
        url.username || url.password || url.port ||
        !/^[a-z0-9-]+$/.test(lesson.id) ||
        (lesson.video && !/^[\w-]{11}$/.test(lesson.video))) {
      throw new Error('Link ou identificador de aula inválido: ' + lesson.id);
    }
  }
}
const bank = {};
const source = await readFile(new URL('../src/questions.txt', import.meta.url), 'utf8');
let moduleId;
for (const line of source.trim().split(/\r?\n/)) {
  if (line.startsWith('# ')) {
    moduleId = line.slice(2);
    if (bank[moduleId]) throw new Error('Avaliação duplicada: '+moduleId);
    bank[moduleId] = [];
    continue;
  }
  const [question, correct, ...distractors] = line.split('|');
  if (!bank[moduleId] || !question || !correct || distractors.length !== 2 ||
      new Set([correct,...distractors]).size !== 3 || distractors.some(value=>!value)) {
    throw new Error('Pergunta inválida em '+moduleId);
  }
  const options = [...distractors];
  const answer = createHash('sha256').update(moduleId+question).digest()[0] % 3;
  options.splice(answer,0,correct);
  bank[moduleId].push({question,options,answer});
}
const moduleIds = JSON.parse(inputs[0]).map(group=>group.id);
if (Object.keys(bank).length !== moduleIds.length || moduleIds.some(id=>bank[id]?.length!==5)) {
  throw new Error('Cada módulo deve ter cinco perguntas.');
}
const logo = await readFile(new URL('../src/controlla-logo.png', import.meta.url));
const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
await mkdir('dist/server', {recursive: true});
await mkdir('public', {recursive: true});
await writeFile('public/.keep', '');
await writeFile('dist/server/index.js', 'const [catalogText, html, css, app, adminJs, watchCoreJs, watchJs, feedbackJs] = ' + JSON.stringify(inputs) + ';\nconst logo = ' + JSON.stringify(logo.toString('base64')) + ';\nconst bank = ' + JSON.stringify(bank) + ';\n' + worker);
