import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRole, canRelease, visibleTracks, canDemoteOrDeactivate } from '../server/access.mjs';

test('normalizeRole: gestor e admin viram admin, o resto vira usuario', () => {
  assert.equal(normalizeRole('gestor'), 'admin');
  assert.equal(normalizeRole('admin'), 'admin');
  assert.equal(normalizeRole('colaborador'), 'usuario');
  assert.equal(normalizeRole(undefined), 'usuario');
});

test('canRelease: trilha interna só para empresa interna', () => {
  assert.equal(canRelease('interna', 'externa'), false);
  assert.equal(canRelease('interna', 'interna'), true);
  assert.equal(canRelease('mista', 'externa'), true);
  assert.equal(canRelease('externa', 'interna'), true);
  assert.equal(canRelease('externa', 'externa'), true);
});

const tracks = [
  { id: 't1', active: true, classification: 'mista' },
  { id: 't2', active: false, classification: 'mista' },
  { id: 't3', active: true, classification: 'interna' }
];

test('visibleTracks: mesma trilha em duas empresas aparece uma vez com os dois nomes', () => {
  const companies = [
    { id: 'b', name: 'Beta', type: 'externa', active: true, track_ids: ['t1'] },
    { id: 'a', name: 'Alfa', type: 'externa', active: true, track_ids: ['t1'] }
  ];
  const result = visibleTracks(companies, tracks);
  assert.equal(result.size, 1);
  assert.deepEqual(result.get('t1'), ['Alfa', 'Beta']);
});

test('visibleTracks: ignora empresa inativa, trilha inativa e interna em empresa externa', () => {
  const companies = [
    { id: 'a', name: 'Alfa', type: 'externa', active: false, track_ids: ['t1'] },
    { id: 'b', name: 'Beta', type: 'externa', active: true, track_ids: ['t2', 't3'] },
    { id: 'c', name: 'Gama', type: 'interna', active: true }
  ];
  assert.equal(visibleTracks(companies, tracks).size, 0);
});

test('visibleTracks: trilha interna aparece para empresa interna', () => {
  const companies = [{ id: 'c', name: 'Controlla', type: 'interna', active: true, track_ids: ['t3'] }];
  assert.deepEqual(visibleTracks(companies, tracks).get('t3'), ['Controlla']);
});

test('canDemoteOrDeactivate: protege o último admin ativo', () => {
  assert.equal(canDemoteOrDeactivate([{ id: 'a', role: 'admin' }], 'a'), false);
  assert.equal(canDemoteOrDeactivate([{ id: 'a', role: 'gestor' }, { id: 'b', role: 'admin' }], 'a'), true);
  assert.equal(canDemoteOrDeactivate([{ id: 'a', role: 'admin' }, { id: 'b', role: 'admin', active: false }], 'a'), false);
  assert.equal(canDemoteOrDeactivate([{ id: 'a', role: 'admin' }, { id: 'u', role: 'usuario' }], 'u'), true);
});
