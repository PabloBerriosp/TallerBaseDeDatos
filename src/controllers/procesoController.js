/**
 * ============================================================================
 * CONTROLADOR DE PROCESOS DE NEGOCIO (FLUJOS BPMN Y PROCEDIMIENTOS ALMACENADOS)
 * ============================================================================
 * Orquesta los tres procesos transaccionales críticos del sistema, delegando
 * la lógica de estado e integridad a procedimientos almacenados en PostgreSQL:
 *
 * 1. DOCUMENTOS (Tareas T03, T04, T06, T11):
 *    Carga de comprobantes externos, detección de proyectos inválidos,
 *    conciliación con gastos existentes, generación de gastos desde documentos,
 *    observación y descarte lógico.
 * 2. PRESUPUESTOS (Control de versiones):
 *    Creación de nuevas revisiones en borrador, edición de líneas presupuestarias
 *    y validación (que congela la versión haciéndola inmutable).
 * 3. CIERRE DE EVENTO (Tarea T10):
 *    Ejecución del cierre contable/operativo de un proyecto.
 */

// --- Dependencias de Modelos ---
const documentoModel = require('../models/documentoModel');
const presupuestoModel = require('../models/presupuestoModel');
const eventoModel = require('../models/eventoModel');
const contraparteModel = require('../models/contraparteModel');
const categoriaModel = require('../models/categoriaModel');

// --- Dependencias de Vistas y Utilidades ---
const docView = require('../views/documentoView');
const preView = require('../views/presupuestoView');
const { limpiar } = require('../utils/format');           // Sanitiza entradas con lista blanca
const { traducirError } = require('../utils/dbErrors');   // Convierte errores SQL en mensajes legibles

// ----------------------------------------------------------------------------
// HELPERS DE NAVEGACIÓN Y MANEJO DE ERRORES
// ----------------------------------------------------------------------------

/**
 * Redirige a una URL interna agregando un mensaje de alerta ('ok' o 'err')
 * en la query string, respetando si la URL ya contiene parámetros ('?').
 *
 * @param {import('express').Response} res - Objeto de respuesta Express.
 * @param {string} url - Ruta interna de destino.
 * @param {'ok'|'err'} tipo - Tipo de mensaje flash.
 * @param {string} msg - Texto del mensaje a mostrar.
 */
const ir = (res, url, tipo, msg) =>
  res.redirect(`${url}${url.includes('?') ? '&' : '?'}${tipo}=${encodeURIComponent(msg)}`);

/**
 * Wrapper de orden superior (Higher-Order Function) para acciones POST/mutaciones.
 * Ejecuta la función principal y, si PostgreSQL lanza una excepción controlada
 * (con propiedad `e.code`), traduce el error y redirige a una ruta interna fija
 * (previniendo ataques de Open Redirect al no usar URLs provenientes del request).
 *
 * @param {Function} fn - Handler asíncrono que ejecuta la acción.
 * @param {Function} volver - Función `(req) => string` que determina la ruta de retorno ante error.
 */
const accion = (fn, volver) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    // Si no tiene código de error SQL, es un fallo inesperado del servidor (HTTP 500)
    if (!e.code) return next(e);
    ir(res, volver(req), 'err', traducirError(e));
  }
};

// Rutas de retorno seguras parametrizadas por ID
const aDocumento = (req) => `/documentos/${encodeURIComponent(req.params.id)}`;
const aVersion = (req) => `/presupuestos/${encodeURIComponent(req.params.id)}`;

// ============================================================================
// 1. PROCESO DE DOCUMENTOS Y CONCILIACIÓN (Tareas T03, T04, T06, T11)
// ============================================================================
const documentos = {
  /**
   * Lista los documentos registrados aplicando filtros opcionales por evento y estado.
   * Ruta esperada: GET /documentos
   */
  async listar(req, res, next) {
    try {
      const filtros = limpiar(req.query, ['eve_codigo', 'estado']);
      const [filas, eventos] = await Promise.all([
        documentoModel.listar(filtros),
        eventoModel.opciones()
      ]);

      res.send(docView.listado(filas, {
        eventos,
        filtros,
        aviso: req.query.ok,
        error: req.query.err
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Renderiza el formulario vacío para cargar un nuevo documento de respaldo.
   * Ruta esperada: GET /documentos/nuevo
   */
  nuevo(req, res) {
    res.send(docView.formulario({}, {}));
  },

  /**
   * Registra un documento externo (factura, boleta, cartola, etc.) en el sistema.
   * Empaqueta campos variables (moneda extranjera, tipo de cambio) en un JSON (`reg_metadata`).
   * Si el código de proyecto recibido no existe en la BD, el procedimiento almacenado
   * igual guarda el documento pero lo marca como 'OBSERVADO' para revisión manual.
   * Ruta esperada: POST /documentos
   */
  async cargar(req, res, next) {
    const datos = limpiar(req.body, [
      'reg_fuente', 'reg_id_externo', 'reg_nro_linea', 'reg_codigo_recibido',
      'reg_fecha_documento', 'reg_monto_documentado_clp',
      'reg_referencia_documento', 'reg_cargado_por'
    ]);

    // Metadatos opcionales variables según origen → se serializan en una sola columna JSONB
    const extra = limpiar(req.body, ['moneda', 'monto_original', 'tipo_cambio']);
    const meta = {};
    if (extra.moneda) meta.moneda = extra.moneda;
    if (extra.monto_original) meta.monto_original = Number(extra.monto_original);
    if (extra.tipo_cambio) meta.tipo_cambio = Number(extra.tipo_cambio);
    datos.reg_metadata = Object.keys(meta).length ? JSON.stringify(meta) : null;

    try {
      const r = await documentoModel.cargar(datos);

      // Evalúa el estado resultante devuelto por el procedimiento almacenado
      const esObservado = r.reg_estado === 'OBSERVADO';
      const msg = esObservado
        ? 'Documento cargado, pero el código de proyecto no existe: quedó OBSERVADO (PROYECTO_INVALIDO)'
        : 'Documento cargado y asignado a su evento; queda PENDIENTE de conciliar';

      ir(res, `/documentos/${r.reg_id}`, esObservado ? 'err' : 'ok', msg);
    } catch (e) {
      if (!e.code) return next(e);
      res.status(422).send(docView.formulario({ ...datos, ...extra }, { error: traducirError(e) }));
    }
  },

  /**
   * Muestra la ficha de detalle de un documento junto con los datos necesarios
   * para conciliarlo, crear un gasto nuevo o reasignarlo a otro evento.
   * Ruta esperada: GET /documentos/:id
   */
  async detalle(req, res, next) {
    try {
      const r = await documentoModel.obtener(req.params.id);
      if (!r) return res.status(404).send('Documento no encontrado');

      // Solo busca gastos candidatos para conciliar si el documento ya tiene un evento válido
      const [candidatos, eventos, contrapartes, categorias] = await Promise.all([
        r.eve_codigo ? documentoModel.gastosCandidatos(r.eve_codigo) : [],
        eventoModel.opciones(),
        contraparteModel.opciones(),
        categoriaModel.opciones('COSTO')
      ]);

      res.send(docView.detalle(r, {
        candidatos,
        eventos,
        contrapartes,
        categorias,
        aviso: req.query.ok,
        error: req.query.err
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Vincula (concilia) un documento pendiente con un gasto ya existente.
   * Valida en BD que ambos pertenezcan al mismo evento/proyecto.
   * Ruta esperada: POST /documentos/:id/conciliar
   */
  conciliar: accion(async (req, res) => {
    const resultado = await documentoModel.conciliar(req.params.id, req.body.gas_id, req.body.revisor);
    const exito = resultado === 'VINCULADO';

    ir(
      res,
      `/documentos/${req.params.id}`,
      exito ? 'ok' : 'err',
      exito ? 'Documento vinculado al gasto' : 'Vínculo rechazado: PROYECTO_INVALIDO (evento distinto)'
    );
  }, aDocumento),

  /**
   * Genera automáticamente un nuevo gasto a partir de los datos de este documento
   * y los deja vinculados entre sí. El gasto nace en estado PENDIENTE de validación (T08).
   * Ruta esperada: POST /documentos/:id/crear-gasto
   */
  crearGasto: accion(async (req, res) => {
    const datos = limpiar(req.body, [
      'con_id', 'cat_id', 'gas_tipo',
      'gas_referencia_contrato', 'gas_descripcion', 'gas_preparado_por'
    ]);
    const gasId = await documentoModel.crearGasto(req.params.id, datos);
    ir(res, `/gastos/${gasId}`, 'ok', 'Gasto creado desde el documento; queda PENDIENTE de revisión (T08)');
  }, aDocumento),

  /**
   * Marca un documento como OBSERVADO con un motivo explícito, excluyéndolo
   * de los reportes consolidados hasta que se subsane el problema.
   * Ruta esperada: POST /documentos/:id/observar
   */
  observar: accion(async (req, res) => {
    await documentoModel.observar(req.params.id, req.body.motivo, req.body.revisor);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Documento observado; queda fuera del consolidado');
  }, aDocumento),

  /**
   * Descarta lógicamente un documento (ej. por estar duplicado), conservando
   * el registro físico en base de datos por trazabilidad de auditoría.
   * Ruta esperada: POST /documentos/:id/descartar
   */
  descartar: accion(async (req, res) => {
    await documentoModel.descartar(req.params.id, req.body.motivo, req.body.revisor);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Documento descartado como copia (se conserva el registro)');
  }, aDocumento),

  /**
   * Corrige el código de evento asignado a un documento (habitualmente tras quedar
   * OBSERVADO por proyecto inválido) y lo devuelve a estado PENDIENTE.
   * Ruta esperada: POST /documentos/:id/asignar-evento
   */
  asignarEvento: accion(async (req, res) => {
    await documentoModel.asignarEvento(req.params.id, req.body.eve_codigo);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Proyecto corregido; el documento vuelve a PENDIENTE');
  }, aDocumento),
};

// ============================================================================
// 2. PROCESO DE PRESUPUESTOS Y VERSIONAMIENTO
// ============================================================================
const presupuestos = {
  /**
   * Lista las versiones de presupuesto registradas, filtrables por código de evento.
   * Ruta esperada: GET /presupuestos
   */
  async listar(req, res, next) {
    try {
      const eveCodigo = req.query.eve_codigo || null;
      const [versiones, eventos] = await Promise.all([
        presupuestoModel.listarVersiones(eveCodigo),
        eventoModel.opciones()
      ]);

      res.send(preView.listado(versiones, {
        eventos,
        eveCodigo,
        aviso: req.query.ok,
        error: req.query.err
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Muestra el detalle de una versión de presupuesto junto con sus partidas/líneas.
   * Ruta esperada: GET /presupuestos/:id
   */
  async detalle(req, res, next) {
    try {
      const v = await presupuestoModel.obtenerVersion(req.params.id);
      if (!v) return res.status(404).send('Versión no encontrada');

      const [lineas, categorias] = await Promise.all([
        presupuestoModel.lineas(v.ver_id),
        categoriaModel.opciones()
      ]);

      res.send(preView.detalle(v, lineas, {
        categorias,
        aviso: req.query.ok,
        error: req.query.err
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Crea una nueva revisión presupuestaria en estado BORRADOR clonando las líneas
   * de la última versión validada del evento (si existe).
   * Ruta esperada: POST /presupuestos
   */
  nuevaRevision: accion(async (req, res) => {
    const verId = await presupuestoModel.nuevaRevision(
      req.body.eve_codigo,
      req.body.preparador,
      req.body.fecha_corte
    );
    ir(res, `/presupuestos/${verId}`, 'ok', 'Revisión creada en BORRADOR con las líneas de la última versión validada');
  }, () => '/presupuestos'),

  /**
   * Modifica el monto o descripción de una línea específica dentro de una versión en borrador.
   * Ruta esperada: POST /presupuestos/:id/lineas/:nro
   */
  actualizarLinea: accion(async (req, res) => {
    await presupuestoModel.actualizarLinea(
      req.params.id,
      req.params.nro,
      req.body.lin_monto_clp,
      req.body.lin_descripcion || null
    );
    ir(res, `/presupuestos/${req.params.id}`, 'ok', `Línea ${req.params.nro} actualizada`);
  }, aVersion),

  /**
   * Añade una nueva partida/categoría a una versión de presupuesto en borrador.
   * Ruta esperada: POST /presupuestos/:id/lineas
   */
  agregarLinea: accion(async (req, res) => {
    const datos = limpiar(req.body, ['cat_id', 'lin_descripcion', 'lin_monto_clp']);
    await presupuestoModel.agregarLinea(req.params.id, datos);
    ir(res, `/presupuestos/${req.params.id}`, 'ok', 'Línea agregada');
  }, aVersion),

  /**
   * Aprueba oficialmente una revisión en borrador. Una vez validada, queda congelada
   * (inmutable) y pasa a ser la línea base oficial para los reportes de control.
   * Ruta esperada: POST /presupuestos/:id/validar
   */
  validar: accion(async (req, res) => {
    const r = await presupuestoModel.validar(req.params.id, req.body.validador);
    ir(
      res,
      `/presupuestos/${req.params.id}`,
      r ? 'ok' : 'err',
      r ? 'Revisión validada: ahora es inmutable' : 'La versión no está en borrador'
    );
  }, aVersion),
};

// ============================================================================
// 3. PROCESO DE CIERRE DE EVENTO (Tarea T10)
// ============================================================================
const cierre = {
  /**
   * Ejecuta el procedimiento almacenado de cierre de un evento.
   * Verifica reglas de negocio en BD (ej. que no queden gastos pendientes o documentos sin conciliar)
   * y devuelve el estado final ('CERRADO' o el motivo de rechazo).
   * Ruta esperada: POST /eventos/:id/cerrar
   */
  cerrar: accion(async (req, res) => {
    const resultado = await eventoModel.cerrar(req.params.id);
    ir(
      res,
      '/eventos',
      resultado === 'CERRADO' ? 'ok' : 'err',
      `${req.params.id}: ${resultado}`
    );
  }, () => '/eventos'),
};

module.exports = { documentos, presupuestos, cierre };