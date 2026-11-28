import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDuration, watchSummary } from '../src/watch-core.js';

test('formatDuration: segundos, minutos e horas em português', () => {
  assert.equal(formatDuration(0), '0 min');
  assert.equal(formatDuration(45), '45 s');
  assert.equal(formatDuration(60), '1 min');
  assert.equal(formatDuration(125), '2 min');
  assert.equal(formatDuration(3600), '1 h');
  assert.equal(formatDuration(3660), '1 h 1 min');
  assert.equal(formatDuration(7384), '2 h 3 min');
  assert.equal(formatDuration(-5), '0 min');
  assert.equal(formatDuration(undefined), '0 min');
});

test('watchSummary: tempo assistido, cobertura do que tem duração conhecida e velocidade média', () => {
  const lessons = [{ id: 'a', type: 'video', duration: 100 }, { id: 'b', type: 'video', duration: 200 }, { id: 'c', type: 'video' }, { id: 'm', type: 'material' }];
  const watch = [
    { lesson_id: 'a', wall_seconds: 50, content_seconds: 100, unique_seconds: 100, duration: 100 },
    { lesson_id: 'b', wall_seconds: 50, content_seconds: 50, unique_seconds: 50, duration: 200 },
    { lesson_id: 'fora', wall_seconds: 999, content_seconds: 999, unique_seconds: 999, duration: 999 }
  ];
  const s = watchSummary(lessons, watch);
  assert.equal(s.wall, 100);
  assert.equal(s.coveredSeconds, 150);
  assert.equal(s.totalSeconds, 300);
  assert.equal(s.coveredPercent, 50);
  assert.equal(s.averageRate, 1.5);
});

test('watchSummary: sem dados, tudo zero e velocidade média 1', () => {
  const s = watchSummary([], []);
  assert.deepEqual([s.wall, s.coveredSeconds, s.totalSeconds, s.coveredPercent, s.averageRate], [0, 0, 0, 0, 1]);
});
