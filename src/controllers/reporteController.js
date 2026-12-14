// Controlador de reportes: obtiene datos de las vistas analíticas y los entrega
// como HTML o JSON. No contiene SQL analítico (Req. 6).
const reporteModel = require('../models/reporteModel');
const eventoModel = require('../models/eventoModel');
const vista = require('../views/reporteView');

module.exports = {
  indice(req, res) {
    res.send(vista.indice(reporteModel.REPORTES));
  },

  async ver(req, res, next) {
    try {
      const r = await reporteModel.consultar(req.params.clave, req.query);
      if (!r) return res.status(404).send('Reporte no encontrado');
      const eventos = await eventoModel.opciones();
      res.send(vista.reporte(req.params.clave, r, req.query, eventos));
    } catch (e) { next(e); }
  },

  async division(req, res, next) {
    try {
      const { tipo = 'CONCIERTO', d1 = '2026-01-01', d2 = '2027-01-01' } = req.query;
      const consultado = Boolean(req.query.tipo);
      const filas = consultado ? await reporteModel.divisionParametrizada(tipo, d1, d2) : [];
      res.send(vista.division({ tipo, d1, d2 }, filas, consultado));
    } catch (e) { next(e); }
  },

  async api(req, res, next) {
    try {
      const r = await reporteModel.consultar(req.params.clave, req.query);
      if (!r) return res.status(404).json({ error: 'Reporte no encontrado' });
      res.json({ reporte: r.def.titulo, vista: r.def.vista, filas: r.rows });
    } catch (e) { next(e); }
  },
};
