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
// Pode ser executado quantas vezes for preciso.
export async function importLegacy({ db, legacyCatalog, now, dryRun = false }) {
  const writes = [];
  const write = (ref, data, options) => { if (!dryRun) writes.push([ref, data, options]); };
  const result = { company: 'exists', track: 'exists', tracks: 0, modules: 0, moved: 0, accounts: 0 };

  const origins = [...new Set(legacyCatalog.map(group => group.track || 'SAP Business One'))];
  const trackIds = new Map(origins.map(name => [name, slug(name)]));
  for (const [index, name] of origins.entries()) {
    const ref = db.collection('tracks').doc(trackIds.get(name));
    if ((await ref.get()).exists) continue;
    result.tracks++;
    result.track = 'created';
    write(ref, { title: name, description: '', classification: 'interna', active: true, order: index, created_at: now, updated_at: now, updated_by: 'migracao' });
  }

  const allTrackIds = [...trackIds.values()];
  const companyRef = db.collection('companies').doc(COMPANY_ID);
  const company = await companyRef.get();
  if (!company.exists) {
    result.company = 'created';
    write(companyRef, { name: 'Controlla', type: 'interna', active: true, track_ids: allTrackIds, created_at: now, updated_at: now, updated_by: 'migracao' });
  } else if (company.data().updated_by === 'migracao') {
    const merged = [...new Set([...(company.data().track_ids ?? []), ...allTrackIds])];
    if (merged.length !== (company.data().track_ids ?? []).length) write(companyRef, { track_ids: merged }, { merge: true });
  }

  for (const [index, group] of legacyCatalog.entries()) {
    const trackId = trackIds.get(group.track || 'SAP Business One');
    const ref = db.collection('modules').doc(group.id);
    const existing = await ref.get();
    if (existing.exists) {
      if (existing.data().updated_by === 'migracao' && existing.data().track_id !== trackId) { // importação antiga: tudo numa só trilha
        result.moved++;
        write(ref, { track_id: trackId }, { merge: true });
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

  await flush(db, writes);
  if (!dryRun) {
    await db.collection('meta').doc('migration').set({ done_at: now, modules: result.modules, accounts: result.accounts }, { merge: true });
  }
  return result;
}
