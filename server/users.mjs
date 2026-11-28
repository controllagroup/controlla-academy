import { canDemoteOrDeactivate } from './access.mjs';
import { validateUser } from './validate.mjs';

// Cria ou atualiza um usuário no Firebase Auth e em accounts/{uid}. deps = { auth, db }.
// Com { merge: true } (formulário de cadastro), um e-mail que já existe só ganha as novas empresas:
// nome, papel e situação atuais são preservados.
export async function upsertUser({ auth, db }, input, actorId, { merge = false } = {}) {
  const parsed = validateUser(input);
  if (!parsed.ok) throw new Error(parsed.error);
  const { email, name, role, company_ids, active } = parsed.value;

  let existing = null;
  try { existing = await auth.getUserByEmail(email); }
  catch (error) { if (error.code !== 'auth/user-not-found') throw error; }

  if (existing && merge) {
    const ref = db.collection('accounts').doc(existing.uid);
    const snapshot = await ref.get();
    const current = snapshot.exists ? snapshot.data() : {};
    await ref.set({
      email, name: current.name || name, role: current.role ?? role, active: current.active !== false,
      company_ids: [...new Set([...(current.company_ids ?? []), ...company_ids])],
      updated_by: actorId, updated_at: new Date().toISOString()
    }, { merge: true });
    return { uid: existing.uid, created: false };
  }

  if (existing) {
    const losesAdmin = role !== 'admin' || !active;
    if (losesAdmin && existing.uid === actorId) throw new Error('Você não pode remover seu próprio acesso de administrador.');
    if (losesAdmin) {
      // Conferência e gravação na mesma transação: dois administradores não conseguem se rebaixar ao mesmo tempo.
      const ref = db.collection('accounts').doc(existing.uid);
      await db.runTransaction(async transaction => {
        const accounts = (await transaction.get(db.collection('accounts'))).docs.map(doc => ({ id: doc.id, ...doc.data() }));
        if (!canDemoteOrDeactivate(accounts, existing.uid)) throw new Error('Não é possível remover o último administrador.');
        transaction.set(ref, { role, active, updated_by: actorId, updated_at: new Date().toISOString() }, { merge: true });
      });
    }
  }

  const user = existing
    ? await auth.updateUser(existing.uid, { displayName: name, disabled: !active })
    : await auth.createUser({ email, displayName: name, emailVerified: false, disabled: !active });

  await db.collection('accounts').doc(user.uid).set({
    email, name, role, company_ids, active, updated_by: actorId, updated_at: new Date().toISOString()
  }, { merge: true });
  if (!active) await auth.revokeRefreshTokens(user.uid);
  return { uid: user.uid, created: !existing };
}
