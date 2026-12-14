// Controladores de los procesos del BPMN que invocan procedimientos almacenados:
// documentos (T03, T04, T06, T11), presupuestos (cambiar presupuesto) y cierre (T10).
const documentoModel = require('../models/documentoModel');
const presupuestoModel = require('../models/presupuestoModel');
const eventoModel = require('../models/eventoModel');
const contraparteModel = require('../models/contraparteModel');
const categoriaModel = require('../models/categoriaModel');
const docView = require('../views/documentoView');
const preView = require('../views/presupuestoView');
const { limpiar } = require('../utils/format');
const { traducirError } = require('../utils/dbErrors');

const ir = (res, url, tipo, msg) => res.redirect(`${url}${url.includes('?') ? '&' : '?'}${tipo}=${encodeURIComponent(msg)}`);

// Ejecuta una acción; si el motor la rechaza, vuelve a una URL interna fija
// con el mensaje traducido (nunca a una URL tomada de la petición).
const accion = (fn, volver) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (e) {
    if (!e.code) return next(e);
    ir(res, volver(req), 'err', traducirError(e));
  }
};
const aDocumento = (req) => `/documentos/${encodeURIComponent(req.params.id)}`;
const aVersion = (req) => `/presupuestos/${encodeURIComponent(req.params.id)}`;

const documentos = {
  async listar(req, res, next) {
    try {
      const filtros = limpiar(req.query, ['eve_codigo', 'estado']);
      const [filas, eventos] = await Promise.all([documentoModel.listar(filtros), eventoModel.opciones()]);
      res.send(docView.listado(filas, { eventos, filtros, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },
  nuevo(req, res) {
    res.send(docView.formulario({}, {}));
  },
  async cargar(req, res, next) {
    const datos = limpiar(req.body, ['reg_fuente', 'reg_id_externo', 'reg_nro_linea', 'reg_codigo_recibido',
      'reg_fecha_documento', 'reg_monto_documentado_clp', 'reg_referencia_documento', 'reg_cargado_por']);
    // Metadatos variables por fuente → objeto JSON enviado como un solo parámetro
    const extra = limpiar(req.body, ['moneda', 'monto_original', 'tipo_cambio']);
    const meta = {};
    if (extra.moneda) meta.moneda = extra.moneda;
    if (extra.monto_original) meta.monto_original = Number(extra.monto_original);
    if (extra.tipo_cambio) meta.tipo_cambio = Number(extra.tipo_cambio);
    datos.reg_metadata = Object.keys(meta).length ? JSON.stringify(meta) : null;
    try {
      const r = await documentoModel.cargar(datos);
      const msg = r.reg_estado === 'OBSERVADO'
        ? 'Documento cargado, pero el código de proyecto no existe: quedó OBSERVADO (PROYECTO_INVALIDO)'
        : 'Documento cargado y asignado a su evento; queda PENDIENTE de conciliar';
      ir(res, `/documentos/${r.reg_id}`, r.reg_estado === 'OBSERVADO' ? 'err' : 'ok', msg);
    } catch (e) {
      if (!e.code) return next(e);
      res.status(422).send(docView.formulario({ ...datos, ...extra }, { error: traducirError(e) }));
    }
  },
  async detalle(req, res, next) {
    try {
      const r = await documentoModel.obtener(req.params.id);
      if (!r) return res.status(404).send('Documento no encontrado');
      const [candidatos, eventos, contrapartes, categorias] = await Promise.all([
        r.eve_codigo ? documentoModel.gastosCandidatos(r.eve_codigo) : [],
        eventoModel.opciones(), contraparteModel.opciones(), categoriaModel.opciones('COSTO')]);
      res.send(docView.detalle(r, { candidatos, eventos, contrapartes, categorias, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },
  conciliar: accion(async (req, res) => {
    const resultado = await documentoModel.conciliar(req.params.id, req.body.gas_id, req.body.revisor);
    ir(res, `/documentos/${req.params.id}`, resultado === 'VINCULADO' ? 'ok' : 'err',
      resultado === 'VINCULADO' ? 'Documento vinculado al gasto' : 'Vínculo rechazado: PROYECTO_INVALIDO (evento distinto)');
  }, aDocumento),
  crearGasto: accion(async (req, res) => {
    const datos = limpiar(req.body, ['con_id', 'cat_id', 'gas_tipo', 'gas_referencia_contrato', 'gas_descripcion', 'gas_preparado_por']);
    const gasId = await documentoModel.crearGasto(req.params.id, datos);
    ir(res, `/gastos/${gasId}`, 'ok', 'Gasto creado desde el documento; queda PENDIENTE de revisión (T08)');
  }, aDocumento),
  observar: accion(async (req, res) => {
    await documentoModel.observar(req.params.id, req.body.motivo, req.body.revisor);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Documento observado; queda fuera del consolidado');
  }, aDocumento),
  descartar: accion(async (req, res) => {
    await documentoModel.descartar(req.params.id, req.body.motivo, req.body.revisor);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Documento descartado como copia (se conserva el registro)');
  }, aDocumento),
  asignarEvento: accion(async (req, res) => {
    await documentoModel.asignarEvento(req.params.id, req.body.eve_codigo);
    ir(res, `/documentos/${req.params.id}`, 'ok', 'Proyecto corregido; el documento vuelve a PENDIENTE');
  }, aDocumento),
};

const presupuestos = {
  async listar(req, res, next) {
    try {
      const eveCodigo = req.query.eve_codigo || null;
      const [versiones, eventos] = await Promise.all([presupuestoModel.listarVersiones(eveCodigo), eventoModel.opciones()]);
      res.send(preView.listado(versiones, { eventos, eveCodigo, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },
  async detalle(req, res, next) {
    try {
      const v = await presupuestoModel.obtenerVersion(req.params.id);
      if (!v) return res.status(404).send('Versión no encontrada');
      const [lineas, categorias] = await Promise.all([presupuestoModel.lineas(v.ver_id), categoriaModel.opciones()]);
      res.send(preView.detalle(v, lineas, { categorias, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },
  nuevaRevision: accion(async (req, res) => {
    const verId = await presupuestoModel.nuevaRevision(req.body.eve_codigo, req.body.preparador, req.body.fecha_corte);
    ir(res, `/presupuestos/${verId}`, 'ok', 'Revisión creada en BORRADOR con las líneas de la última versión validada');
  }, () => '/presupuestos'),
  actualizarLinea: accion(async (req, res) => {
    await presupuestoModel.actualizarLinea(req.params.id, req.params.nro, req.body.lin_monto_clp, req.body.lin_descripcion || null);
    ir(res, `/presupuestos/${req.params.id}`, 'ok', `Línea ${req.params.nro} actualizada`);
  }, aVersion),
  agregarLinea: accion(async (req, res) => {
    await presupuestoModel.agregarLinea(req.params.id, limpiar(req.body, ['cat_id', 'lin_descripcion', 'lin_monto_clp']));
    ir(res, `/presupuestos/${req.params.id}`, 'ok', 'Línea agregada');
  }, aVersion),
  validar: accion(async (req, res) => {
    const r = await presupuestoModel.validar(req.params.id, req.body.validador);
    ir(res, `/presupuestos/${req.params.id}`, r ? 'ok' : 'err', r ? 'Revisión validada: ahora es inmutable' : 'La versión no está en borrador');
  }, aVersion),
};

const cierre = {
  cerrar: accion(async (req, res) => {
    const resultado = await eventoModel.cerrar(req.params.id);
    ir(res, '/eventos', resultado === 'CERRADO' ? 'ok' : 'err', `${req.params.id}: ${resultado}`);
  }, () => '/eventos'),
};

module.exports = { documentos, presupuestos, cierre };
