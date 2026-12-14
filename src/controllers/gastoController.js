// Controlador de gastos y pagos (tareas T06, T08, T09 y T11 del BPMN).
const gastoModel = require('../models/gastoModel');
const eventoModel = require('../models/eventoModel');
const contraparteModel = require('../models/contraparteModel');
const categoriaModel = require('../models/categoriaModel');
const vista = require('../views/gastoView');
const { limpiar } = require('../utils/format');
const { traducirError } = require('../utils/dbErrors');

const CAMPOS = ['eve_codigo', 'con_id', 'cat_id', 'gas_fecha_incurrido', 'gas_monto_clp', 'gas_tipo',
  'gas_referencia_contrato', 'gas_descripcion', 'gas_preparado_por'];

async function catalogos() {
  const [eventos, contrapartes, categorias] = await Promise.all([
    eventoModel.opciones(), contraparteModel.opciones(), categoriaModel.opciones('COSTO')]);
  return { eventos, contrapartes, categorias };
}

const volver = (res, id, tipo, msg) => res.redirect(`/gastos/${id}?${tipo}=${encodeURIComponent(msg)}`);

module.exports = {
  async listar(req, res, next) {
    try {
      const filtros = limpiar(req.query, ['eve_codigo', 'estado']);
      const [filas, eventos] = await Promise.all([gastoModel.listar(filtros), eventoModel.opciones()]);
      res.send(vista.listado(filas, { eventos, filtros, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },

  async nuevo(req, res, next) {
    try {
      res.send(vista.formulario({}, await catalogos()));
    } catch (e) { next(e); }
  },

  async crear(req, res, next) {
    const datos = limpiar(req.body, CAMPOS);
    try {
      const { gas_id: id } = await gastoModel.crear(datos);
      volver(res, id, 'ok', 'Gasto registrado como PENDIENTE de revisión');
    } catch (e) {
      if (!e.code) return next(e);
      res.status(422).send(vista.formulario(datos, { ...(await catalogos()), error: traducirError(e) }));
    }
  },

  async detalle(req, res, next) {
    try {
      const g = await gastoModel.obtener(req.params.id);
      if (!g) return res.status(404).send('Gasto no encontrado');
      const [documentos, pagos, historial] = await Promise.all([
        gastoModel.documentos(g.gas_id), gastoModel.pagos(g.gas_id), gastoModel.historial(g.gas_id)]);
      res.send(vista.detalle(g, { documentos, pagos, historial, aviso: req.query.ok, error: req.query.err }));
    } catch (e) { next(e); }
  },

  async editar(req, res, next) {
    try {
      const g = await gastoModel.obtener(req.params.id);
      if (!g) return res.status(404).send('Gasto no encontrado');
      res.send(vista.formulario(g, { ...(await catalogos()), id: g.gas_id }));
    } catch (e) { next(e); }
  },

  async actualizar(req, res, next) {
    const datos = limpiar(req.body, CAMPOS);
    try {
      const r = await gastoModel.actualizar(req.params.id, datos);
      if (!r) return volver(res, req.params.id, 'err', 'Solo se editan gastos pendientes u observados');
      volver(res, req.params.id, 'ok', 'Gasto actualizado');
    } catch (e) {
      if (!e.code) return next(e);
      const g = await gastoModel.obtener(req.params.id);
      res.status(422).send(vista.formulario({ ...g, ...datos, eve_codigo: g.eve_codigo },
        { ...(await catalogos()), id: req.params.id, error: traducirError(e) }));
    }
  },

  async validar(req, res, next) {
    try {
      const r = await gastoModel.validar(req.params.id, req.body.revisor || null);
      volver(res, req.params.id, r ? 'ok' : 'err', r ? 'Gasto validado' : 'El gasto no está en un estado validable');
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  async anular(req, res, next) {
    try {
      const motivo = (req.body.motivo || '').trim() || null;
      const r = await gastoModel.anular(req.params.id, motivo, req.body.revisor || null);
      volver(res, req.params.id, r ? 'ok' : 'err', r ? 'Gasto anulado (se conserva el registro)' : 'No se puede anular: ya está anulado o tiene pagos');
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  async registrarPago(req, res, next) {
    try {
      const datos = limpiar(req.body, ['pag_fecha', 'pag_monto_clp', 'pag_referencia', 'pag_registrado_por']);
      await gastoModel.registrarPago(req.params.id, datos);
      volver(res, req.params.id, 'ok', 'Pago registrado');
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  async api(req, res, next) {
    try {
      res.json(await gastoModel.listar(limpiar(req.query, ['eve_codigo', 'estado'])));
    } catch (e) { next(e); }
  },
};
