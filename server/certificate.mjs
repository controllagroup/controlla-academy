// Certificado de conclusão: A4 paisagem, identidade visual da Controlla (azul-marinho, azul e verde).
// HTML autocontido: o CSP do portal permite apenas o logo do próprio site, a fonte Ubuntu e estilos em linha.

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

const corner = `
  <polygon points="0,0 112,0 0,76" fill="#040b2d"/>
  <polygon points="0,0 78,0 0,52" fill="#04155d"/>
  <polygon points="0,79 115,0 120,0 0,84" fill="#2fd39a"/>`;

const background = `<svg class="bg" viewBox="0 0 297 210" preserveAspectRatio="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="dots" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".45" fill="#04155d" opacity=".10"/></pattern>
  </defs>
  <rect width="297" height="210" fill="#f7f8fb"/>
  <rect width="297" height="210" fill="url(#dots)"/>
  <g fill="none" stroke="#04155d" opacity=".05" stroke-width="1.2">
    <circle cx="148.5" cy="105" r="48"/><circle cx="148.5" cy="105" r="68"/><circle cx="148.5" cy="105" r="88"/>
  </g>
  <g>${corner}</g>
  <g transform="rotate(180 148.5 105)">${corner}</g>
</svg>`;

const seal = `<svg class="seal" viewBox="0 0 100 100" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
  <circle cx="50" cy="50" r="46" fill="#040b2d"/>
  <circle cx="50" cy="50" r="41" fill="none" stroke="#2fd39a" stroke-width="2"/>
  <path d="M30 51l14 14 27-30" fill="none" stroke="#2fd39a" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const styles = `
@page{size:A4 landscape;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{background:#e9ecf3;color:#040b2d;font-family:"Ubuntu",system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}
:root{--s:1}
.fit{width:calc(297mm*var(--s));height:calc(210mm*var(--s));margin:16px auto}
.sheet{position:relative;width:297mm;height:210mm;margin:0;background:#fff;overflow:hidden;box-shadow:0 6px 28px rgba(4,11,45,.25);transform:scale(var(--s));transform-origin:0 0}
@media screen and (max-width:1160px){:root{--s:.92}}
@media screen and (max-width:1060px){:root{--s:.84}}
@media screen and (max-width:960px){:root{--s:.74}}
@media screen and (max-width:840px){:root{--s:.64}}
@media screen and (max-width:720px){:root{--s:.54}}
@media screen and (max-width:620px){:root{--s:.46}}
@media screen and (max-width:540px){:root{--s:.4}}
@media screen and (max-width:470px){:root{--s:.34}}
@media screen and (max-width:400px){:root{--s:.29}}
@media screen and (max-width:340px){:root{--s:.25}}
.bg{position:absolute;inset:0;width:100%;height:100%}
.frame{position:absolute;inset:9mm;border:1.2mm solid #04155d;pointer-events:none}
.frame::after{content:"";position:absolute;inset:2.2mm;border:.3mm solid #2fd39a}
.content{position:relative;z-index:1;height:100%;padding:18mm 34mm 16mm;display:flex;flex-direction:column;align-items:center;text-align:center}
header{background:#040b2d;border-radius:3mm;padding:3.5mm 8mm;box-shadow:0 0 0 .8mm #fff,0 0 0 1.1mm #2fd39a}
header img{display:block;width:44mm;height:auto}
.eyebrow{margin:6mm 0 0;font-size:3.4mm;letter-spacing:1.4mm;font-weight:500;color:#04155d}
h1{margin:2mm 0 0;font-size:11.5mm;line-height:1.1;font-weight:700;color:#040b2d}
.lead{margin:6mm 0 0;font-size:4mm;color:#505d78}
h2{margin:2mm 0 0;max-width:210mm;font-size:12mm;line-height:1.15;font-weight:500;color:#04155d;overflow-wrap:anywhere;border-bottom:.6mm solid #2fd39a;padding:0 10mm 1.5mm}
.text{margin:5mm 0 0;max-width:200mm;font-size:4.4mm;line-height:1.5}
.text strong{color:#04155d}
.score{margin:4mm 0 0;font-size:4.4mm;font-weight:700;color:#04155d}
.score span{font-weight:400;color:#505d78}
footer{margin-top:auto;display:flex;flex-direction:column;align-items:center;gap:1.5mm;font-size:3.3mm;color:#505d78}
footer strong{color:#040b2d}
.seal{display:block;width:20mm;height:20mm}
.ident{margin:1mm 0 0;font-size:2.8mm;color:#505d78;overflow-wrap:anywhere}
.brand{text-transform:uppercase;margin:2mm 0 0;font-size:3mm;letter-spacing:.8mm;color:#04155d;font-weight:500}
.hint{max-width:297mm;margin:0 auto 16px;text-align:center;font-size:.9rem;color:#505d78}
@media print{:root{--s:1}body{background:#fff}.fit{width:297mm;height:210mm;margin:0}.sheet{box-shadow:none;break-inside:avoid;transform:none}.hint{display:none}}
`;

export function certificateHtml({ name, moduleTitle, trackTitle, score, total = 5, issuedAt, certificateId, verifyUrl }) {
  const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date(issuedAt));
  const percent = Math.round(Number(score) / Number(total || 5) * 100);
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Certificado | Controlla Academy</title>' +
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Ubuntu:400,500,700&amp;display=swap">' +
    '<style>' + styles + '</style></head><body>' +
    '<div class="fit"><main class="sheet">' + background + '<div class="frame"></div><div class="content">' +
    '<header><img src="/controlla-logo.png" alt="Controlla"></header>' +
    '<p class="eyebrow">CONTROLLA ACADEMY</p>' +
    '<h1>Certificado de Conclusão</h1>' +
    '<p class="lead">Certificamos que</p>' +
    '<h2>' + escapeHtml(name) + '</h2>' +
    '<p class="text">concluiu com êxito o módulo <strong>' + escapeHtml(moduleTitle) + '</strong>' +
    (trackTitle ? ' da trilha <strong>' + escapeHtml(trackTitle) + '</strong>' : '') + '.</p>' +
    '<p class="score">Aproveitamento de ' + percent + '% <span>· ' + Number(score) + ' de ' + Number(total || 5) + ' acertos</span></p>' +
    '<footer>' + seal + '<p><strong>Emitido em</strong> ' + escapeHtml(date) + '</p></footer>' +
    '<p class="brand">Controlla Group</p>' +
    '<p class="ident">Identificador ' + escapeHtml(certificateId) + '</p>' +
    (verifyUrl ? '<p class="ident">Verifique a autenticidade em ' + escapeHtml(verifyUrl) + '</p>' : '') +
    '</div></main></div>' +
    '<p class="hint">Use a opção Imprimir do navegador (Ctrl+P) e escolha "Salvar como PDF", em A4 paisagem.</p>' +
    '</body></html>';
}
