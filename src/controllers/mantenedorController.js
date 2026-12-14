// Controlador genérico de mantenedores maestros: orquesta Modelo ↔ Vista.
// No contiene SQL; delega en el modelo y traduce los errores del motor.
const vista = require('../views/mantenedorView');
const { limpiar } = require('../utils/format');
const { traducirError } = require('../utils/dbErrors');

function crearMantenedor(cfg) {
  const nombresCampos = cfg.campos.map((c) => c.campo);

  async function camposConOpciones() {
    return Promise.all(cfg.campos.map(async (c) =>
      (c.cargarOpciones ? { ...c, opciones: await c.cargarOpciones() } : c)));
  }

  return {
    async listar(req, res, next) {
      try {
        const incluirBajas = req.query.bajas === '1';
        const filas = await cfg.modelo.listar({ incluirBajas });
        res.send(vista.listado(cfg, filas, { incluirBajas, aviso: req.query.ok, error: req.query.err }));
      } catch (e) { next(e); }
    },

    async nuevo(req, res, next) {
      try {
        const campos = await camposConOpciones();
        res.send(vista.formulario({ ...cfg, campos }, cfg.valoresIniciales || {}, { esEdicion: false }));
      } catch (e) { next(e); }
    },

    async crear(req, res, next) {
      const datos = limpiar(req.body, nombresCampos);
      try {
        await cfg.modelo.crear(datos);
        res.redirect(`${cfg.ruta}?ok=${encodeURIComponent(`${cfg.singular} creado correctamente`)}`);
      } catch (e) {
        if (!e.code) return next(e);
        // Duplicados y dominios inválidos los detecta el motor (UNIQUE / CHECK)
        const campos = await camposConOpciones();
        res.status(422).send(vista.formulario({ ...cfg, campos }, datos, { esEdicion: false, error: traducirError(e) }));
      }
    },

    async editar(req, res, next) {
      try {
        const fila = await cfg.modelo.obtener(req.params.id);
        if (!fila) return res.status(404).send('Registro no encontrado');
        const campos = await camposConOpciones();
        res.send(vista.formulario({ ...cfg, campos }, fila, { esEdicion: true, id: req.params.id }));
      } catch (e) { next(e); }
    },

    async actualizar(req, res, next) {
      const datos = limpiar(req.body, nombresCampos);
      try {
        const r = await cfg.modelo.actualizar(req.params.id, datos);
        if (!r) return res.status(404).send('Registro no encontrado');
        res.redirect(`${cfg.ruta}?ok=${encodeURIComponent(`${cfg.singular} actualizado`)}`);
      } catch (e) {
        if (!e.code) return next(e);
        const campos = await camposConOpciones();
        res.status(422).send(vista.formulario({ ...cfg, campos }, datos,
          { esEdicion: true, id: req.params.id, error: traducirError(e) }));
      }
    },

    async darDeBaja(req, res, next) {
      try {
        const r = await cfg.modelo.darDeBaja(req.params.id);
        const msg = r ? `${cfg.singular} dado de baja (borrado lógico)` : 'El registro no existe o ya estaba de baja';
        res.redirect(`${cfg.ruta}?${r ? 'ok' : 'err'}=${encodeURIComponent(msg)}`);
      } catch (e) { next(e); }
    },

    async reactivar(req, res, next) {
      try {
        await cfg.modelo.reactivar(req.params.id);
        res.redirect(`${cfg.ruta}?bajas=1&ok=${encodeURIComponent(`${cfg.singular} reactivado`)}`);
      } catch (e) { next(e); }
    },

    // API JSON (lectura) para clientes externos
    async api(req, res, next) {
      try {
        res.json(await cfg.modelo.listar({ incluirBajas: req.query.bajas === '1' }));
      } catch (e) { next(e); }
    },
  };
}

module.exports = { crearMantenedor };
