import { auth, firestore } from '../server/firebase.mjs';
import { upsertUser } from '../server/users.mjs';

// Uso: npm run conta -- email@empresa.com "Nome Completo" usuario|admin [empresa1,empresa2]
const [email, name, role = 'usuario', companies = 'controlla'] = process.argv.slice(2);
try {
  const { uid, created } = await upsertUser({ auth, db: firestore },
    { email, name, role, company_ids: companies.split(',').map(value => value.trim()).filter(Boolean) }, 'script', { merge: true });
  console.log(`Conta ${created ? 'criada' : 'atualizada'}: ${email} (${role}, uid ${uid}). A pessoa pode usar "Criar ou redefinir senha" no portal.`);
} catch (error) {
  console.error(error.message);
  console.error('Uso: npm run conta -- email@empresa.com "Nome Completo" usuario|admin [empresas separadas por vírgula]');
  process.exitCode = 1;
}
