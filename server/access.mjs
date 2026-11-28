// Regras puras de acesso: sem Firestore, sem rede.

export const normalizeRole = role => (role === 'admin' || role === 'gestor' ? 'admin' : 'usuario');

// Trilha interna só pode ser liberada para empresa interna.
export const canRelease = (classification, companyType) =>
  !(classification === 'interna' && companyType !== 'interna');

// Retorna Map<trackId, nomesDasEmpresas[]> apenas com o que o usuário pode ver.
export function visibleTracks(companies, tracks) {
  const byId = new Map(tracks.filter(track => track.active).map(track => [track.id, track]));
  const result = new Map();
  for (const company of companies) {
    if (!company.active) continue;
    for (const trackId of company.track_ids ?? []) {
      const track = byId.get(trackId);
      if (!track || !canRelease(track.classification, company.type)) continue;
      const names = result.get(trackId) ?? new Set();
      names.add(company.name);
      result.set(trackId, names);
    }
  }
  return new Map([...result].map(([id, names]) => [id, [...names].sort((a, b) => a.localeCompare(b, 'pt-BR'))]));
}

// Falso se o alvo é o único administrador ativo.
export function canDemoteOrDeactivate(accounts, targetId) {
  const isActiveAdmin = account => normalizeRole(account.role) === 'admin' && account.active !== false;
  const target = accounts.find(account => account.id === targetId);
  if (!target || !isActiveAdmin(target)) return true;
  return accounts.some(account => account.id !== targetId && isActiveAdmin(account));
}
