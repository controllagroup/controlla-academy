const COMPANY_ID = 'controlla';
const TRACK_ID = 'sap-business-one';

// Importa o catálogo antigo (catalog.json) para o Firestore. Só acrescenta; nunca sobrescreve.
// Pode ser executado quantas vezes for preciso.
export async function importLegacy({ db, legacyCatalog, now, dryRun = false }) {
  const write = (ref, data, options) => (dryRun ? undefined : ref.set(data, options));
  const result = { company: 'exists', track: 'exists', modules: 0, accounts: 0 };

  const companyRef = db.collection('companies').doc(COMPANY_ID);
  if (!(await companyRef.get()).exists) {
    result.company = 'created';
    await write(companyRef, { name: 'Controlla', type: 'interna', active: true, track_ids: [TRACK_ID], created_at: now, updated_at: now, updated_by: 'migracao' });
  }

  const trackRef = db.collection('tracks').doc(TRACK_ID);
  if (!(await trackRef.get()).exists) {
    result.track = 'created';
    await write(trackRef, { title: 'SAP Business One', description: '', classification: 'interna', active: true, order: 0, created_at: now, updated_at: now, updated_by: 'migracao' });
  }

  for (const [index, group] of legacyCatalog.entries()) {
    const ref = db.collection('modules').doc(group.id);
    if ((await ref.get()).exists) continue;
    result.modules++;
    await write(ref, {
      track_id: TRACK_ID, title: group.title, active: true, order: index,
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
    await write(account.ref, { company_ids: [COMPANY_ID] }, { merge: true });
  }

  if (!dryRun) {
    await db.collection('meta').doc('migration').set({ done_at: now, modules: result.modules, accounts: result.accounts }, { merge: true });
  }
  return result;
}
