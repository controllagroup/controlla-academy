// Firebase Auth falso: apenas os métodos usados em server/users.mjs.

export function createFakeAuth(initial = []) {
  const users = new Map(initial.map(user => [user.uid, { disabled: false, emailVerified: false, ...user }]));
  const revoked = [];
  let counter = users.size;
  const notFound = () => Object.assign(new Error('user-not-found'), { code: 'auth/user-not-found' });
  return {
    users, revoked,
    async getUserByEmail(email) {
      const user = [...users.values()].find(item => item.email === email);
      if (!user) throw notFound();
      return { ...user };
    },
    async createUser(props) {
      const uid = `uid-${++counter}`;
      users.set(uid, { uid, disabled: false, emailVerified: false, ...props });
      return { ...users.get(uid) };
    },
    async updateUser(uid, props) {
      if (!users.has(uid)) throw notFound();
      users.set(uid, { ...users.get(uid), ...props });
      return { ...users.get(uid) };
    },
    async revokeRefreshTokens(uid) { revoked.push(uid); }
  };
}
