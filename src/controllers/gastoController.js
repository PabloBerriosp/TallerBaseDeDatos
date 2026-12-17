/**
 * ============================================================================
 * CONTROLADOR DE GASTOS Y PAGOS
 * ============================================================================
 * Gestiona el ciclo de vida operativo de los gastos asociados a eventos
 * (Tareas T06, T08, T09 y T11 del flujo BPMN):
 * - Registro y edición de gastos en borrador/pendientes.
 * - Validación y anulación lógica (conservando trazabilidad histórica).
 * - Registro de pagos parciales o totales asociados a gastos aprobados.
 */

// --- Dependencias de Modelos (acceso a base de datos) ---
const gastoModel = require('../models/gastoModel');
const eventoModel = require('../models/eventoModel');
const contraparteModel = require('../models/contraparteModel');
const categoriaModel = require('../models/categoriaModel');

// --- Dependencias de Vista y Utilidades ---
const vista = require('../views/gastoView');
const { limpiar } = require('../utils/format');           // Sanitiza y filtra objetos según lista blanca
const { traducirError } = require('../utils/dbErrors');   // Convierte códigos de error SQL en mensajes legibles

/**
 * Lista blanca (allowlist) de campos permitidos desde formularios HTML.
 * Evita la asignación masiva (Mass Assignment) o inyección de propiedades no deseadas.
 */
const CAMPOS = [
  'eve_codigo', 'con_id', 'cat_id', 'gas_fecha_incurrido',
  'gas_monto_clp', 'gas_tipo', 'gas_referencia_contrato',
  'gas_descripcion', 'gas_preparado_por'
];

/**
 * Carga en paralelo los catálogos necesarios para desplegar los selectores
 * (dropdowns) en los formularios de creación y edición de gastos.
 * Nota: Solo trae categorías cuya naturaleza sea 'COSTO'.
 *
 * @returns {Promise<{eventos: Array, contrapartes: Array, categorias: Array}>}
 */
async function catalogos() {
  const [eventos, contrapartes, categorias] = await Promise.all([
    eventoModel.opciones(),
    contraparteModel.opciones(),
    categoriaModel.opciones('COSTO')
  ]);
  return { eventos, contrapartes, categorias };
}

/**
 * Helper de redirección: vuelve a la ficha de detalle de un gasto pasando
 * un mensaje de éxito ('ok') o error ('err') codificado en la URL (query params).
 *
 * @param {import('express').Response} res - Objeto de respuesta de Express.
 * @param {string|number} id - Identificador único del gasto (gas_id).
 * @param {'ok'|'err'} tipo - Tipo de alerta visual a mostrar en la vista.
 * @param {string} msg - Mensaje descriptivo para el usuario.
 */
const volver = (res, id, tipo, msg) =>
  res.redirect(`/gastos/${id}?${tipo}=${encodeURIComponent(msg)}`);

module.exports = {
  /**
   * Lista los gastos registrados aplicando filtros opcionales por evento y estado.
   * Ruta esperada: GET /gastos
   */
  async listar(req, res, next) {
    try {
      // Extrae únicamente los parámetros de búsqueda permitidos desde la URL
      const filtros = limpiar(req.query, ['eve_codigo', 'estado']);

      // Consulta en paralelo los gastos filtrados y el catálogo de eventos (para el filtro)
      const [filas, eventos] = await Promise.all([
        gastoModel.listar(filtros),
        eventoModel.opciones()
      ]);

      res.send(vista.listado(filas, {
        eventos,
        filtros,
        aviso: req.query.ok,   // Mensaje de éxito opcional tras redirección
        error: req.query.err   // Mensaje de error opcional tras redirección
      }));
    } catch (e) {
      next(e); // Delega errores inesperados al middleware global de errores
    }
  },

  /**
   * Renderiza el formulario vacío para registrar un nuevo gasto.
   * Ruta esperada: GET /gastos/nuevo
   */
  async nuevo(req, res, next) {
    try {
      // Envía un objeto vacío {} porque no hay datos previos que precargar
      res.send(vista.formulario({}, await catalogos()));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Procesa el envío del formulario de creación de un nuevo gasto.
   * Si ocurre un error controlado de base de datos (ej. validación o clave foránea),
   * vuelve a mostrar el formulario con los datos ingresados y el mensaje traducido (HTTP 422).
   * Ruta esperada: POST /gastos
   */
  async crear(req, res, next) {
    const datos = limpiar(req.body, CAMPOS);
    try {
      const { gas_id: id } = await gastoModel.crear(datos);
      volver(res, id, 'ok', 'Gasto registrado como PENDIENTE de revisión');
    } catch (e) {
      // Si no tiene propiedad 'code', es un error inesperado de servidor (no de BD)
      if (!e.code) return next(e);

      // HTTP 422 Unprocessable Entity: error de validación o regla de negocio
      res.status(422).send(vista.formulario(datos, {
        ...(await catalogos()),
        error: traducirError(e)
      }));
    }
  },

  /**
   * Muestra la ficha completa de un gasto, cargando en paralelo:
   * 1. Documentos de respaldo vinculados (facturas, boletas, cotizaciones).
   * 2. Pagos realizados contra este gasto.
   * 3. Historial de auditoría y cambios de estado.
   * Ruta esperada: GET /gastos/:id
   */
  async detalle(req, res, next) {
    try {
      const g = await gastoModel.obtener(req.params.id);
      if (!g) return res.status(404).send('Gasto no encontrado');

      // Carga simultánea de toda la información relacionada para minimizar latencia
      const [documentos, pagos, historial] = await Promise.all([
        gastoModel.documentos(g.gas_id),
        gastoModel.pagos(g.gas_id),
        gastoModel.historial(g.gas_id)
      ]);

      res.send(vista.detalle(g, {
        documentos,
        pagos,
        historial,
        aviso: req.query.ok,
        error: req.query.err
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Renderiza el formulario de edición precargado con los datos actuales del gasto.
   * Ruta esperada: GET /gastos/:id/editar
   */
  async editar(req, res, next) {
    try {
      const g = await gastoModel.obtener(req.params.id);
      if (!g) return res.status(404).send('Gasto no encontrado');

      res.send(vista.formulario(g, {
        ...(await catalogos()),
        id: g.gas_id // Indica a la vista que está en modo edición y no creación
      }));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Guarda los cambios de un gasto existente.
   * Regla de negocio: solo se permite editar gastos en estado PENDIENTE u OBSERVADO.
   * Ruta esperada: POST /gastos/:id
   */
  async actualizar(req, res, next) {
    const datos = limpiar(req.body, CAMPOS);
    try {
      const r = await gastoModel.actualizar(req.params.id, datos);
      // Si el modelo devuelve falsy, el estado actual del gasto no permite modificaciones
      if (!r) return volver(res, req.params.id, 'err', 'Solo se editan gastos pendientes u observados');

      volver(res, req.params.id, 'ok', 'Gasto actualizado');
    } catch (e) {
      if (!e.code) return next(e);

      // Recupera el registro original para preservar campos inmutables (ej. eve_codigo) en la vista
      // antes de volver a renderizar el formulario con el error
      const g = await gastoModel.obtener(req.params.id);
      res.status(422).send(vista.formulario(
        { ...g, ...datos, eve_codigo: g.eve_codigo },
        { ...(await catalogos()), id: req.params.id, error: traducirError(e) }
      ));
    }
  },

  /**
   * Aprueba/valida un gasto (Tarea T08), habilitándolo para recibir pagos.
   * Ruta esperada: POST /gastos/:id/validar
   */
  async validar(req, res, next) {
    try {
      const r = await gastoModel.validar(req.params.id, req.body.revisor || null);
      volver(
        res,
        req.params.id,
        r ? 'ok' : 'err',
        r ? 'Gasto validado' : 'El gasto no está en un estado validable'
      );
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  /**
   * Realiza una anulación lógica del gasto (no se borra físicamente de la BD para mantener auditoría).
   * Falla si el gasto ya estaba anulado o si ya tiene pagos asociados.
   * Ruta esperada: POST /gastos/:id/anular
   */
  async anular(req, res, next) {
    try {
      // Limpia espacios en blanco del motivo; si queda vacío, guarda null
      const motivo = (req.body.motivo || '').trim() || null;
      const r = await gastoModel.anular(req.params.id, motivo, req.body.revisor || null);

      volver(
        res,
        req.params.id,
        r ? 'ok' : 'err',
        r ? 'Gasto anulado (se conserva el registro)' : 'No se puede anular: ya está anulado o tiene pagos'
      );
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  /**
   * Registra un abono o pago total contra un gasto previamente validado (Tarea T09).
   * Ruta esperada: POST /gastos/:id/pagos
   */
  async registrarPago(req, res, next) {
    try {
      const datos = limpiar(req.body, [
        'pag_fecha',
        'pag_monto_clp',
        'pag_referencia',
        'pag_registrado_por'
      ]);
      await gastoModel.registrarPago(req.params.id, datos);
      volver(res, req.params.id, 'ok', 'Pago registrado');
    } catch (e) {
      if (!e.code) return next(e);
      volver(res, req.params.id, 'err', traducirError(e));
    }
  },

  /**
   * Endpoint REST de solo lectura que devuelve el listado de gastos en formato JSON.
   * Útil para integraciones, tablas dinámicas o consumo desde el frontend.
   * Ruta esperada: GET /api/gastos
   */
  async api(req, res, next) {
    try {
      const filtros = limpiar(req.query, ['eve_codigo', 'estado']);
      res.json(await gastoModel.listar(filtros));
    } catch (e) {
      next(e);
    }
  },
};