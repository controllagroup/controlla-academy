const COMPANY_ID = 'controlla';
const slug = text => String(text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'geral';

// Grava em lotes de até 400 quando o banco oferece batch (Firestore real); senão, uma a uma.
async function flush(db, writes) {
  if (!db.batch) { for (const [ref, data, options] of writes) await ref.set(data, options); return; }
  for (let start = 0; start < writes.length; start += 400) {
    const batch = db.batch();
    for (const [ref, data, options] of writes.slice(start, start + 400)) batch.set(ref, data, options);
    await batch.commit();
  }
}

// Importa o catálogo antigo (catalog.json) para o Firestore. Só acrescenta; nunca sobrescreve o que o
// administrador editou. Cada origem do catálogo antigo (ex.: "SAP Business One", "Especializações") vira uma trilha.
// Também preenche o cadastro público de certificados já emitidos. Pode ser executado quantas vezes for preciso.
export async function importLegacy({ db, legacyCatalog, now, dryRun = false }) {
  const writes = [];
  const write = (ref, data, options) => { if (!dryRun) writes.push([ref, data, options]); };
  const result = { company: 'exists', track: 'exists', tracks: 0, modules: 0, moved: 0, accounts: 0, certificates: 0 };

  const origins = [...new Set(legacyCatalog.map(group => group.track || 'SAP Business One'))];
  const trackIds = new Map(origins.map(name => [name, slug(name)]));
  const newTracks = new Map(); // id -> dados da trilha criada nesta execução
  for (const [index, name] of origins.entries()) {
    const ref = db.collection('tracks').doc(trackIds.get(name));
    if ((await ref.get()).exists) continue;
    result.tracks++;
    result.track = 'created';
    const data = { title: name, description: '', classification: 'interna', active: true, order: index, created_at: now, updated_at: now, updated_by: 'migracao' };
    newTracks.set(ref.id, { ref, data });
  }

  // Empresas: id -> { ref, ids: Set } com as trilhas finais; gravadas uma única vez no fim.
  const companyUpdates = new Map();
  const allTrackIds = [...trackIds.values()];
  const companyRef = db.collection('companies').doc(COMPANY_ID);
  const company = await companyRef.get();
  if (!company.exists) {
    result.company = 'created';
    write(companyRef, { name: 'Controlla', type: 'interna', active: true, track_ids: allTrackIds, created_at: now, updated_at: now, updated_by: 'migracao' });
  } else if (company.data().updated_by === 'migracao') {
    companyUpdates.set(companyRef.id, { ref: companyRef, original: company.data().track_ids ?? [], ids: new Set([...(company.data().track_ids ?? []), ...allTrackIds]) });
  }

  const moves = new Map(); // trilha nova -> trilhas antigas de onde saíram módulos
  for (const [index, group] of legacyCatalog.entries()) {
    const trackId = trackIds.get(group.track || 'SAP Business One');
    const ref = db.collection('modules').doc(group.id);
    const existing = await ref.get();
    if (existing.exists) {
      const oldTrack = existing.data().track_id;
      if (existing.data().updated_by === 'migracao' && oldTrack !== trackId) { // importação antiga: tudo numa só trilha
        result.moved++;
        write(ref, { track_id: trackId }, { merge: true });
        moves.set(trackId, new Set([...(moves.get(trackId) ?? []), oldTrack]));
      }
      continue;
    }
    result.modules++;
    write(ref, {
      track_id: trackId, title: group.title, active: true, order: index,
      lessons: group.lessons.map((lesson, position) => ({
        id: lesson.id, title: lesson.title, description: lesson.description ?? '',
        url: lesson.url, video: lesson.video ?? '', type: lesson.type, active: true, order: position
      })),
      created_at: now, updated_at: now, updated_by: 'migracao'
    });
  }

  // Módulos movidos: a trilha nova herda a classificação da antiga e é liberada a quem já via a antiga.
  if (moves.size) {
    const companies = await db.collection('companies').get();
    for (const [newId, oldIds] of moves) {
      for (const oldId of oldIds) {
        const old = await db.collection('tracks').doc(oldId).get();
        if (old.exists && newTracks.has(newId)) newTracks.get(newId).data.classification = old.data().classification;
      }
      for (const doc of companies.docs) {
        const ids = companyUpdates.get(doc.id)?.ids ?? new Set(doc.data().track_ids ?? []);
        if (![...oldIds].some(oldId => ids.has(oldId))) continue;
        companyUpdates.set(doc.id, { ref: doc.ref, original: doc.data().track_ids ?? [], ids: new Set([...ids, newId]) });
      }
    }
  }
  for (const { ref, data } of newTracks.values()) write(ref, data);
  for (const { ref, original, ids } of companyUpdates.values()) {
    if (ids.size !== original.length) write(ref, { track_ids: [...ids] }, { merge: true });
  }

  // Na primeira importação, contas criadas antes dela (company_ids vazio) também entram na Controlla.
  // Depois da migração, vazio é uma escolha do administrador e não é refeito.
  const firstRun = !(await db.collection('meta').doc('migration').get()).exists;
  const accounts = await db.collection('accounts').get();
  for (const account of accounts.docs) {
    const ids = account.data().company_ids;
    if (ids !== undefined && !(firstRun && Array.isArray(ids) && ids.length === 0)) continue;
    result.accounts++;
    write(account.ref, { company_ids: [COMPANY_ID] }, { merge: true });
  }

  // Certificados emitidos antes da verificação pública existir entram no cadastro público.
  const [assessments, registry, moduleDocs, trackDocs] = await Promise.all([
    db.collectionGroup('assessments').get(), db.collection('certificates').get(), db.collection('modules').get(), db.collection('tracks').get()
  ]);
  const known = new Set(registry.docs.map(doc => doc.id));
  const trackTitle = new Map(trackDocs.docs.map(doc => [doc.id, doc.data().title]));
  const info = new Map([...legacyCatalog.map(group => [group.id, { title: group.title, track: group.track ?? '' }]),
    ...moduleDocs.docs.map(doc => [doc.id, { title: doc.data().title, track: trackTitle.get(doc.data().track_id) ?? '' }])]);
  for (const doc of assessments.docs) {
    const record = doc.data();
    if (!record.certificate_id || known.has(record.certificate_id)) continue;
    result.certificates++;
    write(db.collection('certificates').doc(record.certificate_id), {
      user_id: doc.ref.parent.parent.id, module_id: doc.id, name: record.certificate_name ?? '', score: record.certified_score, total: record.certified_total ?? 5,
      issued_at: record.certified_at, module_title: info.get(doc.id)?.title ?? doc.id, track_title: info.get(doc.id)?.track ?? ''
    });
  }

  await flush(db, writes);
  if (!dryRun) {
    await db.collection('meta').doc('migration').set({ done_at: now, modules: result.modules, accounts: result.accounts }, { merge: true });
  }
  return result;
}
