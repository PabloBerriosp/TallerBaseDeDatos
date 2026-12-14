// Rutas: asocian URL y verbo HTTP con la acción del controlador.
const { Router } = require('express');
const maestros = require('../controllers/maestrosController');
const gastos = require('../controllers/gastoController');
const reportes = require('../controllers/reporteController');
const { documentos, presupuestos, cierre } = require('../controllers/procesoController');

const router = Router();

router.get('/', (req, res) => res.redirect('/reportes'));

// Mantenedores maestros: C, R, U y D lógico (soft delete)
for (const [ruta, ctrl] of Object.entries(maestros)) {
  router.get(`/${ruta}`, ctrl.listar);
  router.get(`/${ruta}/nuevo`, ctrl.nuevo);
  router.post(`/${ruta}`, ctrl.crear);
  router.get(`/${ruta}/:id/editar`, ctrl.editar);
  router.post(`/${ruta}/:id`, ctrl.actualizar);
  router.post(`/${ruta}/:id/baja`, ctrl.darDeBaja);
  router.post(`/${ruta}/:id/reactivar`, ctrl.reactivar);
  router.get(`/api/${ruta}`, ctrl.api);
}

// Gastos (transaccional): no se eliminan, se anulan
router.get('/gastos', gastos.listar);
router.get('/gastos/nuevo', gastos.nuevo);
router.post('/gastos', gastos.crear);
router.get('/gastos/:id', gastos.detalle);
router.get('/gastos/:id/editar', gastos.editar);
router.post('/gastos/:id', gastos.actualizar);
router.post('/gastos/:id/validar', gastos.validar);
router.post('/gastos/:id/anular', gastos.anular);
router.post('/gastos/:id/pagos', gastos.registrarPago);
router.get('/api/gastos', gastos.api);

// Documentos de origen: cargar (T03), conciliar (T04/T06), observar o descartar (T11)
router.get('/documentos', documentos.listar);
router.get('/documentos/nuevo', documentos.nuevo);
router.post('/documentos', documentos.cargar);
router.get('/documentos/:id', documentos.detalle);
router.post('/documentos/:id/conciliar', documentos.conciliar);
router.post('/documentos/:id/crear-gasto', documentos.crearGasto);
router.post('/documentos/:id/observar', documentos.observar);
router.post('/documentos/:id/descartar', documentos.descartar);
router.post('/documentos/:id/asignar-evento', documentos.asignarEvento);

// Presupuestos versionados: nueva revisión (procedimiento), editar borrador, validar
router.get('/presupuestos', presupuestos.listar);
router.post('/presupuestos/revision', presupuestos.nuevaRevision);
router.get('/presupuestos/:id', presupuestos.detalle);
router.post('/presupuestos/:id/lineas', presupuestos.agregarLinea);
router.post('/presupuestos/:id/lineas/:nro', presupuestos.actualizarLinea);
router.post('/presupuestos/:id/validar', presupuestos.validar);

// Cierre del evento (T10) mediante procedimiento almacenado
router.post('/eventos/:id/cerrar', cierre.cerrar);

// Reportes analíticos sobre vistas
router.get('/reportes', reportes.indice);
router.get('/reportes/division', reportes.division);
router.get('/reportes/:clave', reportes.ver);
router.get('/api/reportes/:clave', reportes.api);

module.exports = router;
