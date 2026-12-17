/**
 * ============================================================================
 * PLANTILLA BASE HTML (LAYOUT GENERAL DE LA APLICACIÓN)
 * ============================================================================
 * Envuelve el contenido específico de cada vista dentro de una estructura HTML5
 * común y consistente en todo el sitio:
 * - Cabecera (`<header>`) con la identidad de la aplicación y barra de navegación.
 * - Contenedor principal (`<main>`) con título, alertas flash (`aviso` / `error`)
 *   y el cuerpo HTML inyectado por cada vista.
 * - Pie de página (`<footer>`) con créditos del proyecto.
 *
 * Seguridad: Escapa tanto el título como los mensajes de alerta mediante `esc()`
 * para prevenir inyección de código (XSS) vía parámetros de URL (`?ok=...`, `?err=...`).
 */

const { esc } = require('../utils/format');

/**
 * Definición ordenada de los enlaces de navegación principal: `[ruta, etiqueta]`.
 * Centralizar este arreglo facilita agregar o reordenar módulos en un solo lugar.
 */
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

/**
 * Genera el documento HTML completo para responder a una petición HTTP.
 *
 * @param {Object} opciones
 * @param {string} opciones.titulo - Título de la página (se muestra en `<title>` y `<h1>`).
 * @param {string} opciones.contenido - Bloque HTML generado por la vista específica.
 * @param {string|null} [opciones.aviso=null] - Mensaje informativo/éxito opcional (`?ok=...`).
 * @param {string|null} [opciones.error=null] - Mensaje de error opcional (`?err=...` o HTTP 422).
 * @param {string} [opciones.ruta=''] - Ruta base actual para resaltar la pestaña activa del menú.
 * @returns {string} Documento HTML5 completo listo para enviar con `res.send()`.
 */
function layout({ titulo, contenido, aviso = null, error = null, ruta = '' }) {
  // Construye los enlaces del menú marcando con clase 'activo' la sección en la que está el usuario
  const menu = MENU.map(([href, txt]) =>
    `<a href="${href}" class="${ruta.startsWith(href) ? 'activo' : ''}">${txt}</a>`
  ).join('');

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