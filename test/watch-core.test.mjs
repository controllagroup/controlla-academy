import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker, ALLOWED_RATES, snapRate, mergeIntervals, intervalsLength } from '../src/watch-core.js';

// Simula a reprodução: um "relógio" em ms e uma posição do vídeo em segundos.
function play(tracker, { seconds, rate = 1, startPos = 0, startT = 0, playing = true, step = 1, duration = 600 }) {
  let t = startT, pos = startPos;
  tracker.sample({ playing, position: pos, rate, duration, t });
  for (let i = 0; i < seconds / step; i++) {
    t += step * 1000;
    if (playing) pos += step * rate;
    tracker.sample({ playing, position: pos, rate, duration, t });
  }
  return { t, pos };
}

test('reprodução normal a 1x: tempo real, velocidade e trecho coberto', () => {
  const tracker = createTracker();
  play(tracker, { seconds: 10 });
  const report = tracker.flush();
  assert.equal(Math.round(report.wall), 10);
  assert.deepEqual(report.rates, { 1: 10 });
  assert.deepEqual(report.ranges, [[0, 10]]);
  assert.equal(report.duration, 600);
});

test('a 2x: cada segundo real cobre dois segundos de vídeo', () => {
  const tracker = createTracker();
  play(tracker, { seconds: 5, rate: 2 });
  const report = tracker.flush();
  assert.equal(Math.round(report.wall), 5);
  assert.deepEqual(report.rates, { 2: 5 });
  assert.deepEqual(report.ranges, [[0, 10]]);
});

test('troca de velocidade no meio acumula nas duas faixas', () => {
  const tracker = createTracker();
  const a = play(tracker, { seconds: 4, rate: 1 });
  play(tracker, { seconds: 3, rate: 1.5, startPos: a.pos, startT: a.t });
  const report = tracker.flush();
  assert.equal(Math.round(report.rates[1]), 4);
  assert.equal(Math.round(report.rates[1.5]), 3);
});

test('pausa não conta tempo e fecha o trecho; retomada abre outro', () => {
  const tracker = createTracker();
  const a = play(tracker, { seconds: 5 });
  const paused = play(tracker, { seconds: 30, playing: false, startPos: a.pos, startT: a.t });
  play(tracker, { seconds: 5, startPos: paused.pos, startT: paused.t });
  const report = tracker.flush();
  assert.equal(Math.round(report.wall), 10);
  assert.deepEqual(report.ranges, [[0, 5], [5, 10]]);
});

test('pular o vídeo (seek) abre um novo trecho e não conta o salto como assistido', () => {
  const tracker = createTracker();
  const a = play(tracker, { seconds: 5 });
  play(tracker, { seconds: 5, startPos: 300, startT: a.t });
  const report = tracker.flush();
  assert.deepEqual(report.ranges, [[0, 5], [300, 305]]);
  assert.ok(report.wall <= 11);
});

test('voltar e rever o trecho gera trechos repetidos (a união é feita no servidor)', () => {
  const tracker = createTracker();
  const a = play(tracker, { seconds: 5 });
  play(tracker, { seconds: 5, startPos: 0, startT: a.t });
  const report = tracker.flush();
  assert.equal(report.ranges.length, 2);
  assert.equal(intervalsLength(mergeIntervals(report.ranges)), 5);
});

test('amostra com intervalo grande e posição incompatível (aba suspensa) não conta tempo', () => {
  const tracker = createTracker();
  tracker.sample({ playing: true, position: 0, rate: 1, duration: 100, t: 0 });
  tracker.sample({ playing: true, position: 1, rate: 1, duration: 100, t: 1000 });
  tracker.sample({ playing: true, position: 2, rate: 1, duration: 100, t: 3600000 });
  const report = tracker.flush();
  assert.ok(report.wall < 5);
});

test('flush sem nada assistido devolve null; segundo flush não repete o que já foi enviado', () => {
  const tracker = createTracker();
  assert.equal(tracker.flush(), null);
  play(tracker, { seconds: 4 });
  assert.ok(tracker.flush());
  assert.equal(tracker.flush(), null);
});

test('velocidade fora da lista é ajustada para a mais próxima permitida', () => {
  assert.equal(snapRate(1.2), 1.25);
  assert.equal(snapRate(3), 3);
  assert.equal(snapRate(0.1), 0.25);
  assert.equal(snapRate(9), 4);
  assert.ok(ALLOWED_RATES.includes(snapRate(1.37)));
});

test('mergeIntervals junta, ordena e mede', () => {
  assert.deepEqual(mergeIntervals([[10, 20], [0, 5], [4, 8], [20, 25]]), [[0, 8], [10, 25]]);
  assert.equal(intervalsLength([[0, 8], [10, 25]]), 23);
});
