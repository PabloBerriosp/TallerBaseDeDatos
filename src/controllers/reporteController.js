/**
 * ============================================================================
 * CONTROLADOR DE REPORTES Y CONSULTAS ANALÍTICAS
 * ============================================================================
 * Gestiona la presentación de indicadores y vistas analíticas de negocio
 * (cumpliendo el Requerimiento 6: separación estricta entre capa web y SQL).
 * - No contiene consultas SQL ni lógica de agregación; delega todo al modelo
 *   y a las vistas materializadas/analíticas definidas en PostgreSQL.
 * - Entrega resultados tanto en formato HTML (para navegación) como JSON (API).
 */

// --- Dependencias de Modelos y Vistas ---
const reporteModel = require('../models/reporteModel');
const eventoModel = require('../models/eventoModel');
const vista = require('../views/reporteView');

module.exports = {
  /**
   * Renderiza el menú o catálogo principal con todos los reportes disponibles.
   * Ruta esperada: GET /reportes
   */
  indice(req, res) {
    res.send(vista.indice(reporteModel.REPORTES));
  },

  /**
   * Ejecuta y muestra un reporte analítico específico identificado por su clave.
   * Soporta filtros dinámicos vía query string (ej. ?eve_codigo=PRJ-2026-001).
   * Ruta esperada: GET /reportes/:clave
   */
  async ver(req, res, next) {
    try {
      const r = await reporteModel.consultar(req.params.clave, req.query);
      // Si la clave no existe en el diccionario reporteModel.REPORTES, devuelve 404
      if (!r) return res.status(404).send('Reporte no encontrado');

      // Carga la lista de eventos para poblar el selector de filtro en la interfaz
      const eventos = await eventoModel.opciones();

      res.send(vista.reporte(req.params.clave, r, req.query, eventos));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Consulta especial de división relacional parametrizada (ej. proveedores o recursos
   * presentes en TODOS los eventos de un tipo determinado dentro de un rango de fechas).
   * Si la URL no incluye el parámetro `tipo`, solo renderiza el formulario de búsqueda vacío.
   * Ruta esperada: GET /reportes/division
   */
  async division(req, res, next) {
    try {
      // Valores por defecto para los filtros si el usuario aún no envía el formulario
      const {
        tipo = 'CONCIERTO',
        d1 = '2026-01-01',
        d2 = '2027-01-01'
      } = req.query;

      // Indica si el usuario ya presionó "Consultar" o si es la carga inicial de la página
      const consultado = Boolean(req.query.tipo);

      const filas = consultado
        ? await reporteModel.divisionParametrizada(tipo, d1, d2)
        : [];

      res.send(vista.division({ tipo, d1, d2 }, filas, consultado));
    } catch (e) {
      next(e);
    }
  },

  /**
   * Endpoint REST de solo lectura que expone los datos crudos de un reporte en JSON.
   * Útil para exportar datos, alimentar gráficos en frontend o integraciones externas.
   * Ruta esperada: GET /api/reportes/:clave
   */
  async api(req, res, next) {
    try {
      const r = await reporteModel.consultar(req.params.clave, req.query);
      if (!r) return res.status(404).json({ error: 'Reporte no encontrado' });

      res.json({
        reporte: r.def.titulo,
        vista: r.def.vista,
        filas: r.rows
      });
    } catch (e) {
      next(e);
    }
  },
};