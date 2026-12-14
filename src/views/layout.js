// Vista: plantilla común. Solo renderiza HTML con los datos que recibe.
const { esc } = require('../utils/format');

const MENU = [
  ['/eventos', 'Eventos'],
  ['/recintos', 'Recintos'],
  ['/artistas', 'Artistas'],
  ['/contrapartes', 'Contrapartes'],
  ['/categorias', 'Categorías'],
  ['/presupuestos', 'Presupuestos'],
  ['/documentos', 'Documentos'],
  ['/gastos', 'Gastos'],
  ['/reportes', 'Reportes'],
];

function layout({ titulo, contenido, aviso = null, error = null, ruta = '' }) {
  const menu = MENU.map(([href, txt]) =>
    `<a href="${href}" class="${ruta.startsWith(href) ? 'activo' : ''}">${txt}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(titulo)} · Productora de Eventos</title>
  <link rel="stylesheet" href="/estilos.css">
</head>
<body>
  <header>
    <div class="marca">Productora de Eventos <span>Seguimiento económico</span></div>
    <nav>${menu}</nav>
  </header>
  <main>
    <h1>${esc(titulo)}</h1>
    ${aviso ? `<div class="aviso">${esc(aviso)}</div>` : ''}
    ${error ? `<div class="error">${esc(error)}</div>` : ''}
    ${contenido}
  </main>
  <footer>Taller de Base de Datos 2-2026 · Hitos 2 y 3 · Express MVC + PostgreSQL</footer>
</body>
</html>`;
}

module.exports = { layout };
