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

// Conteúdo visível por módulo: uma empresa pode liberar a trilha e esconder módulos (hidden_modules)
// e aulas (hidden_lessons). Um módulo/aula aparece se ao menos uma empresa elegível não o escondeu.
// Retorna Map<moduleId, { companies: string[], lessonVisible(lessonId): boolean }>.
export function visibleContent(companies, tracks, modules) {
  const trackById = new Map(tracks.filter(track => track.active).map(track => [track.id, track]));
  const result = new Map();
  for (const module of modules) {
    if (module.active === false) continue;
    const track = trackById.get(module.track_id);
    if (!track) continue;
    const eligible = companies.filter(company => company.active &&
      (company.track_ids ?? []).includes(track.id) && canRelease(track.classification, company.type) &&
      !(company.hidden_modules ?? []).includes(module.id));
    if (!eligible.length) continue;
    const dues = eligible.map(company => company.deadlines?.[track.id]).filter(Boolean).sort();
    result.set(module.id, {
      due: dues[0] ?? null,
      companies: [...new Set(eligible.map(company => company.name))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
      lessonVisible: lessonId => eligible.some(company => !(company.hidden_lessons ?? []).includes(lessonId))
    });
  }
  return result;
}
