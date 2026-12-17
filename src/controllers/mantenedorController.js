/**
 * ============================================================================
 * FÁBRICA DE CONTROLADORES DE MANTENEDORES (CRUD GENÉRICO)
 * ============================================================================
 * Genera dinámicamente un controlador Express completo para cualquier entidad
 * maestra (Recintos, Artistas, Categorías, Contrapartes, Eventos, etc.).
 * - Orquesta el flujo entre Modelo ↔ Vista sin contener consultas SQL.
 * - Implementa borrado lógico (dar de baja / reactivar).
 * - Sanitiza las entradas del usuario mediante lista blanca (`limpiar`).
 * - Traduce errores de integridad del motor de BD (UNIQUE, CHECK) a HTTP 422.
 */

// --- Dependencias de Vista y Utilidades ---
const vista = require('../views/mantenedorView');
const { limpiar } = require('../utils/format');           // Filtra propiedades según lista blanca
const { traducirError } = require('../utils/dbErrors');   // Convierte códigos SQL en mensajes amigables

/**
 * Crea y devuelve un objeto controlador con los métodos CRUD estándar
 * a partir de un objeto de configuración declarativa (`cfg`).
 *
 * @param {Object} cfg - Configuración del mantenedor (definida en maestrosController.js).
 * @param {string} cfg.ruta - Ruta base en Express (ej. '/recintos').
 * @param {string} cfg.singular - Nombre en singular para mensajes de alerta (ej. 'Recinto').
 * @param {Object} cfg.modelo - Modelo con métodos: listar, obtener, crear, actualizar, darDeBaja, reactivar.
 * @param {Array<Object>} cfg.campos - Definición de campos del formulario (nombre, tipo, validaciones, cargarOpciones).
 * @param {Object} [cfg.valoresIniciales] - Valores por defecto para el formulario de creación.
 * @returns {Object} Controlador listo para conectar a las rutas de Express.
 */
function crearMantenedor(cfg) {
  // Extrae únicamente los nombres de columna permitidos para armar la lista blanca de sanitización
  const nombresCampos = cfg.campos.map((c) => c.campo);

  /**
   * Resuelve de forma paralela las opciones dinámicas (ej. selectores cargados desde BD)
   * para todos los campos que definan una función `cargarOpciones`.
   *
   * @returns {Promise<Array<Object>>} Arreglo de campos con su propiedad `opciones` hidratada.
   */
  async function camposConOpciones() {
    return Promise.all(
      cfg.campos.map(async (c) =>
        c.cargarOpciones ? { ...c, opciones: await c.cargarOpciones() } : c
      )
    );
  }

  return {
    /**
     * Lista los registros de la entidad en una tabla HTML.
     * Si la query string incluye `?bajas=1`, también muestra los registros dados de baja.
     * Ruta esperada: GET {cfg.ruta}
     */
    async listar(req, res, next) {
      try {
        const incluirBajas = req.query.bajas === '1';
        const filas = await cfg.modelo.listar({ incluirBajas });

        res.send(vista.listado(cfg, filas, {
          incluirBajas,
          aviso: req.query.ok,   // Mensaje de éxito opcional tras redirección
          error: req.query.err   // Mensaje de error opcional tras redirección
        }));
      } catch (e) {
        next(e);
      }
    },

    /**
     * Renderiza el formulario vacío (o con valores iniciales) para crear un registro nuevo.
     * Ruta esperada: GET {cfg.ruta}/nuevo
     */
    async nuevo(req, res, next) {
      try {
        const campos = await camposConOpciones();
        res.send(
          vista.formulario(
            { ...cfg, campos },
            cfg.valoresIniciales || {},
            { esEdicion: false }
          )
        );
      } catch (e) {
        next(e);
      }
    },

    /**
     * Procesa la creación de un nuevo registro.
     * Ante errores controlados de BD (duplicados UNIQUE, dominios CHECK), devuelve HTTP 422
     * y vuelve a pintar el formulario conservando los datos que escribió el usuario.
     * Ruta esperada: POST {cfg.ruta}
     */
    async crear(req, res, next) {
      const datos = limpiar(req.body, nombresCampos);
      try {
        await cfg.modelo.crear(datos);
        res.redirect(`${cfg.ruta}?ok=${encodeURIComponent(`${cfg.singular} creado correctamente`)}`);
      } catch (e) {
        // Si no tiene código de error de BD, se delega al manejador global (HTTP 500)
        if (!e.code) return next(e);

        const campos = await camposConOpciones();
        res.status(422).send(
          vista.formulario(
            { ...cfg, campos },
            datos,
            { esEdicion: false, error: traducirError(e) }
          )
        );
      }
    },

    /**
     * Renderiza el formulario de edición precargado con los datos del registro solicitado.
     * Ruta esperada: GET {cfg.ruta}/:id/editar
     */
    async editar(req, res, next) {
      try {
        const fila = await cfg.modelo.obtener(req.params.id);
        if (!fila) return res.status(404).send('Registro no encontrado');

        const campos = await camposConOpciones();
        res.send(
          vista.formulario(
            { ...cfg, campos },
            fila,
            { esEdicion: true, id: req.params.id }
          )
        );
      } catch (e) {
        next(e);
      }
    },

    /**
     * Guarda los cambios enviados desde el formulario de edición.
     * Ruta esperada: POST {cfg.ruta}/:id
     */
    async actualizar(req, res, next) {
      const datos = limpiar(req.body, nombresCampos);
      try {
        const r = await cfg.modelo.actualizar(req.params.id, datos);
        if (!r) return res.status(404).send('Registro no encontrado');

        res.redirect(`${cfg.ruta}?ok=${encodeURIComponent(`${cfg.singular} actualizado`)}`);
      } catch (e) {
        if (!e.code) return next(e);

        const campos = await camposConOpciones();
        res.status(422).send(
          vista.formulario(
            { ...cfg, campos },
            datos,
            { esEdicion: true, id: req.params.id, error: traducirError(e) }
          )
        );
      }
    },

    /**
     * Realiza un borrado lógico (soft-delete) del registro, marcándolo como inactivo
     * para preservar la integridad histórica en tablas relacionadas (gastos, eventos, etc.).
     * Ruta esperada: POST {cfg.ruta}/:id/baja
     */
    async darDeBaja(req, res, next) {
      try {
        const r = await cfg.modelo.darDeBaja(req.params.id);
        const msg = r
          ? `${cfg.singular} dado de baja (borrado lógico)`
          : 'El registro no existe o ya estaba de baja';

        res.redirect(`${cfg.ruta}?${r ? 'ok' : 'err'}=${encodeURIComponent(msg)}`);
      } catch (e) {
        next(e);
      }
    },

    /**
     * Revierte un borrado lógico dejando el registro nuevamente activo y redirige
     * manteniendo visible el filtro de bajas (`?bajas=1`).
     * Ruta esperada: POST {cfg.ruta}/:id/reactivar
     */
    async reactivar(req, res, next) {
      try {
        await cfg.modelo.reactivar(req.params.id);
        res.redirect(`${cfg.ruta}?bajas=1&ok=${encodeURIComponent(`${cfg.singular} reactivado`)}`);
      } catch (e) {
        next(e);
      }
    },

    /**
     * Endpoint REST de solo lectura que devuelve el listado en formato JSON
     * para consumo de clientes externos o scripts del frontend.
     * Ruta esperada: GET /api{cfg.ruta}
     */
    async api(req, res, next) {
      try {
        res.json(await cfg.modelo.listar({ incluirBajas: req.query.bajas === '1' }));
      } catch (e) {
        next(e);
      }
    },
  };
}

module.exports = { crearMantenedor };