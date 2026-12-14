// Utilidades de presentación usadas por las vistas.
const clp = new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });

function esc(valor) {
  if (valor === null || valor === undefined) return '';
  return String(valor)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fecha(valor) {
  if (!valor) return '';
  const d = valor instanceof Date ? valor : new Date(valor);
  if (Number.isNaN(d.getTime())) return esc(valor);
  return d.toISOString().slice(0, 10);
}

function formatear(valor, tipo) {
  if (valor === null || valor === undefined || valor === '') return '<span class="nulo">—</span>';
  switch (tipo) {
    case 'clp': return clp.format(Number(valor));
    case 'pct': return `${num.format(Number(valor))} %`;
    case 'num': return num.format(Number(valor));
    case 'fecha': return fecha(valor);
    case 'bool': return valor === true || valor === 't' || valor === 'true' ? 'Sí' : 'No';
    default: return esc(valor);
  }
}

// Convierte strings vacíos del formulario en NULL para la BD.
function limpiar(body, campos) {
  const datos = {};
  for (const c of campos) {
    const v = body[c];
    datos[c] = v === undefined || (typeof v === 'string' && v.trim() === '') ? null : String(v).trim();
  }
  return datos;
}

// Los UUID se muestran abreviados (8 primeros caracteres); el enlace usa el completo
function idCorto(id) {
  return esc(String(id ?? '').slice(0, 8));
}

module.exports = { idCorto, esc, fecha, formatear, limpiar };
