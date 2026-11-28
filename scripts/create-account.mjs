import { auth, firestore } from '../server/firebase.mjs';
import { normalizeEmail, validEmail } from '../server/accounts.mjs';

const [rawEmail, rawName, rawRole = 'colaborador'] = process.argv.slice(2);
const email = normalizeEmail(rawEmail);
const name = String(rawName || '').trim();
const role = rawRole;
if (!validEmail(email) || !name || name.length > 200 || !['colaborador', 'gestor'].includes(role)) {
  throw new Error('Uso: npm run conta -- email@empresa.com "Nome Completo" colaborador|gestor');
}
let user;
try {
  user = await auth.getUserByEmail(email);
  if (!user.emailVerified) user = await auth.updateUser(user.uid, { displayName: name });
  else user = await auth.updateUser(user.uid, { displayName: name });
} catch (error) {
  if (error.code !== 'auth/user-not-found') throw error;
  user = await auth.createUser({ email, displayName: name, emailVerified: false, disabled: false });
}
await firestore.collection('accounts').doc(user.uid).set({
  email,
  name,
  role,
  updated_at: new Date().toISOString()
}, { merge: true });
console.log(`Conta liberada: ${email} (${role}). A pessoa poderá solicitar o link para criar ou redefinir a senha.`);
