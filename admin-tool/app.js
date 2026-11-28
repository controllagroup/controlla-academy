const rows = document.querySelector('#peopleRows');
const notice = document.querySelector('#notice');
const submit = document.querySelector('#submit');
const resultsCard = document.querySelector('#resultsCard');
const resultsList = document.querySelector('#resultsList');

function addRow(name = '', email = '', role = 'colaborador') {
  if (rows.children.length >= 50) return showNotice('O limite é de 50 participantes por envio.', 'error');
  const tr = document.createElement('tr');
  tr.innerHTML = '<td><input class="person-name" maxlength="200" placeholder="Nome completo" required></td>' +
    '<td><input class="person-email" type="email" maxlength="254" placeholder="nome@empresa.com" required></td>' +
    '<td><select class="person-role"><option value="colaborador">Colaborador</option><option value="gestor">Gestor</option></select></td>' +
    '<td><button class="remove" type="button" title="Remover participante" aria-label="Remover participante">×</button></td>';
  tr.querySelector('.person-name').value = name;
  tr.querySelector('.person-email').value = email;
  tr.querySelector('.person-role').value = role;
  tr.querySelector('.remove').addEventListener('click', () => {
    if (rows.children.length > 1) tr.remove();
    else { tr.querySelectorAll('input').forEach(input => input.value = ''); tr.querySelector('select').value = 'colaborador'; }
  });
  rows.append(tr);
}
function showNotice(message, type = 'info') {
  notice.textContent = message;
  notice.className = `notice ${type}`;
  notice.hidden = false;
}
function escapeText(value) {
  const node = document.createElement('span'); node.textContent = value; return node.innerHTML;
}

document.querySelector('#addRow').addEventListener('click', () => addRow());
submit.addEventListener('click', async () => {
  notice.hidden = true;
  resultsCard.hidden = true;
  const file = document.querySelector('#serviceFile').files[0];
  const apiKey = document.querySelector('#apiKey').value.trim();
  if (!file || !apiKey) return showNotice('Informe a chave da API Web e selecione o JSON da conta de serviço.', 'error');
  let serviceAccount;
  try { serviceAccount = JSON.parse(await file.text()); }
  catch { return showNotice('O arquivo selecionado não contém um JSON válido.', 'error'); }
  const people = [...rows.querySelectorAll('tr')].map(row => ({
    name: row.querySelector('.person-name').value.trim(),
    email: row.querySelector('.person-email').value.trim(),
    role: row.querySelector('.person-role').value
  }));
  if (people.some(person => !person.name || !person.email)) return showNotice('Preencha o nome e o e-mail de todas as linhas.', 'error');
  submit.disabled = true;
  submit.textContent = 'Cadastrando e enviando e-mails…';
  showNotice('Conectando ao Firebase. Aguarde até o resultado aparecer.', 'info');
  try {
    const response = await fetch('/api/cadastrar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: 'controlla-academy', apiKey, serviceAccount, people })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Não foi possível concluir o cadastro.');
    resultsList.replaceChildren();
    for (const result of data.results) {
      const item = document.createElement('li');
      const outcome = result.ok
        ? `${result.created ? 'Conta criada' : 'Conta atualizada'}${result.emailSent ? ' · link de senha enviado' : ' · link de senha não enviado'}`
        : `Falhou · ${result.message}`;
      item.innerHTML = `<span>${escapeText(result.email)}</span><span class="${result.ok ? result.emailSent ? 'ok' : 'muted' : 'bad'}">${escapeText(outcome)}</span>`;
      resultsList.append(item);
    }
    resultsCard.hidden = false;
    const failed = data.results.filter(result => !result.ok).length;
    const missed = data.results.filter(result => result.ok && !result.emailSent).length;
    showNotice(failed ? `${failed} cadastro(s) precisam de correção. Veja os detalhes abaixo.` : missed ? 'Contas cadastradas. Para quem não recebeu o e-mail, solicite a redefinição pela página do portal.' : 'Concluído. As contas foram cadastradas e os links enviados por e-mail.', failed ? 'error' : 'info');
    if (!failed) {
      rows.replaceChildren(); addRow();
    }
  } catch (error) {
    showNotice(error.message || 'Não foi possível acessar o Firebase. Confira sua conexão e as credenciais.', 'error');
  } finally {
    serviceAccount = null;
    document.querySelector('#serviceFile').value = '';
    submit.disabled = false;
    submit.textContent = 'Cadastrar e enviar link';
  }
});
document.querySelector('#closeApp').addEventListener('click', async () => {
  await fetch('/api/encerrar', { method: 'POST' }).catch(() => {});
  document.body.innerHTML = '<main><h1>Painel encerrado</h1><p>Você pode fechar esta aba.</p></main>';
});
addRow();
