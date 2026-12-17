/**
 * ============================================================================
 * ENRUTADOR PRINCIPAL DE LA APLICACIÓN (EXPRESS ROUTER)
 * ============================================================================
 * Define la tabla completa de endpoints HTTP (verbo + URL) y los conecta con
 * sus respectivos métodos en los controladores.
 *
 * Estructura de rutas:
 * 1. Raíz (`/`)                  -> Redirige al panel principal de reportes.
 * 2. Mantenedores Maestros       -> Generación dinámica de CRUD + borrado lógico
 *                                   (/recintos, /artistas, /categorias, /contrapartes, /eventos).
 * 3. Gastos y Pagos              -> Ciclo de vida contable y abonos (sin borrado físico).
 * 4. Documentos de Origen        -> Ingesta, conciliación, observación y descarte.
 * 5. Presupuestos Versionados    -> Revisiones en borrador, edición de partidas y validación.
 * 6. Cierre de Eventos           -> Ejecución de cierre operativo (Tarea T10).
 * 7. Reportes y KPIs             -> Consultas analíticas en HTML y endpoints REST JSON.
 */

const { Router } = require('express');

// --- Importación de Controladores ---
const maestros = require('../controllers/maestrosController');
const gastos = require('../controllers/gastoController');
const reportes = require('../controllers/reporteController');
const { documentos, presupuestos, cierre } = require('../controllers/procesoController');

const router = Router();

// ----------------------------------------------------------------------------
// 1. RUTA RAÍZ (HOME)
// ----------------------------------------------------------------------------
// Al ingresar a la raíz del sitio, redirige directamente a la vista de reportes
router.get('/', (req, res) => res.redirect('/reportes'));

// ----------------------------------------------------------------------------
// 2. MANTENEDORES MAESTROS (TAREA T01 - CRUD + SOFT DELETE)
// ----------------------------------------------------------------------------
// Itera sobre cada entidad configurada en `maestrosController` (recintos, artistas,
// categorias, contrapartes, eventos) y registra automáticamente sus 8 rutas estándar.
// Nota: Se usa POST para edición/baja/reactivación por compatibilidad nativa con formularios HTML.
for (const [ruta, ctrl] of Object.entries(maestros)) {
  router.get(`/${ruta}`, ctrl.listar);                  // Tabla principal (soporta ?bajas=1)
  router.get(`/${ruta}/nuevo`, ctrl.nuevo);             // Formulario de creación vacío
  router.post(`/${ruta}`, ctrl.crear);                  // Guarda el nuevo registro
  router.get(`/${ruta}/:id/editar`, ctrl.editar);       // Formulario de edición precargado
  router.post(`/${ruta}/:id`, ctrl.actualizar);         // Guarda cambios de edición
  router.post(`/${ruta}/:id/baja`, ctrl.darDeBaja);     // Borrado lógico (marca como inactivo)
  router.post(`/${ruta}/:id/reactivar`, ctrl.reactivar);// Revierte el borrado lógico
  router.get(`/api/${ruta}`, ctrl.api);                 // Endpoint REST de solo lectura (JSON)
}

// ----------------------------------------------------------------------------
// 3. GASTOS Y PAGOS (TAREAS T06, T08, T09 Y T11)
// ----------------------------------------------------------------------------
// Información financiera: no admite eliminación física, solo anulación lógica.
router.get('/gastos', gastos.listar);                     // Listado con filtros por evento y estado
router.get('/gastos/nuevo', gastos.nuevo);                // Formulario para registrar gasto
router.post('/gastos', gastos.crear);                     // Crea gasto en estado PENDIENTE
router.get('/gastos/:id', gastos.detalle);                // Ficha completa (documentos, pagos e historial)
router.get('/gastos/:id/editar', gastos.editar);          // Formulario de edición (solo pendientes/observados)
router.post('/gastos/:id', gastos.actualizar);            // Guarda modificaciones del gasto
router.post('/gastos/:id/validar', gastos.validar);       // Aprueba el gasto (T08) habilitándolo para pago
router.post('/gastos/:id/anular', gastos.anular);         // Anulación lógica (solo si no tiene pagos)
router.post('/gastos/:id/pagos', gastos.registrarPago);   // Registra un abono o pago total (T09)
router.get('/api/gastos', gastos.api);                    // Endpoint REST de solo lectura (JSON)

// ----------------------------------------------------------------------------
// 4. DOCUMENTOS DE ORIGEN Y CONCILIACIÓN (TAREAS T03, T04, T06 Y T11)
// ----------------------------------------------------------------------------
router.get('/documentos', documentos.listar);                           // Listado priorizado por pendientes/observados
router.get('/documentos/nuevo', documentos.nuevo);                      // Formulario de carga de comprobante externo
router.post('/documentos', documentos.cargar);                          // Registra documento y valida proyecto vía trigger
router.get('/documentos/:id', documentos.detalle);                      // Ficha del documento y opciones de conciliación
router.post('/documentos/:id/conciliar', documentos.conciliar);         // Vincula documento a un gasto existente
router.post('/documentos/:id/crear-gasto', documentos.crearGasto);      // Genera un gasto nuevo desde el documento
router.post('/documentos/:id/observar', documentos.observar);           // Marca como OBSERVADO con motivo explícito
router.post('/documentos/:id/descartar', documentos.descartar);         // Descarta lógicamente (ej. documento duplicado)
router.post('/documentos/:id/asignar-evento', documentos.asignarEvento);// Corrige evento inválido y vuelve a PENDIENTE

// ----------------------------------------------------------------------------
// 5. PRESUPUESTOS VERSIONADOS
// ----------------------------------------------------------------------------
// Nota de orden: `/presupuestos/revision` debe declararse antes de `/presupuestos/:id`
// para evitar que Express interprete la palabra "revision" como un parámetro `:id`.
router.get('/presupuestos', presupuestos.listar);                         // Listado de versiones por evento
router.post('/presupuestos/revision', presupuestos.nuevaRevision);        // Clona última versión validada en BORRADOR
router.get('/presupuestos/:id', presupuestos.detalle);                    // Detalle de partidas de la versión
router.post('/presupuestos/:id/lineas', presupuestos.agregarLinea);       // Agrega nueva partida (solo en borrador)
router.post('/presupuestos/:id/lineas/:nro', presupuestos.actualizarLinea);// Edita monto/glosa de una línea existente
router.post('/presupuestos/:id/validar', presupuestos.validar);           // Congela la versión haciéndola inmutable

// ----------------------------------------------------------------------------
// 6. PROCESO DE CIERRE DE EVENTO (TAREA T10)
// ----------------------------------------------------------------------------
// Invoca el procedimiento almacenado de cierre contable/operativo del proyecto
router.post('/eventos/:id/cerrar', cierre.cerrar);

// ----------------------------------------------------------------------------
// 7. REPORTES ANALÍTICOS Y KPIs
// ----------------------------------------------------------------------------
// Nota de orden: `/reportes/division` se declara antes de la ruta dinámica `/reportes/:clave`
// para que no sea capturada como una clave genérica del diccionario REPORTES.
router.get('/reportes', reportes.indice);                 // Catálogo principal de reportes disponibles
router.get('/reportes/division', reportes.division);      // Consulta parametrizada de división relacional (Q4)
router.get('/reportes/:clave', reportes.ver);             // Renderiza reporte HTML según clave (q1, kpi1, etc.)
router.get('/api/reportes/:clave', reportes.api);         // Devuelve datos crudos del reporte en JSON

module.exports = router;