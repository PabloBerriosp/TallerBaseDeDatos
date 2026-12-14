// Conexión a PostgreSQL. Las credenciales provienen exclusivamente de
// variables de entorno (.env en local, panel del proveedor en la nube);
// nunca se escriben en el código.
require('dotenv').config();
const { Pool } = require('pg');

const esquema = process.env.DB_SCHEMA || 'productora';
if (!/^[a-z_][a-z0-9_]*$/.test(esquema)) {
  throw new Error('DB_SCHEMA contiene caracteres no permitidos');
}

// En la nube (Neon, Supabase, Render) se entrega una sola URL de conexión.
// En local se usan variables separadas.
let config;
if (process.env.DATABASE_URL) {
  config = {
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
  };
} else {
  const requeridas = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
  const faltantes = requeridas.filter((v) => !process.env[v]);
  if (faltantes.length) {
    throw new Error(`Faltan variables de entorno: ${faltantes.join(', ')}. Copie .env.example como .env`);
  }
  config = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
  };
}

const pool = new Pool({ ...config, max: 10 });

// Cada conexión nueva trabaja sobre el esquema del proyecto
pool.on('connect', (client) => client.query(`SET search_path TO ${esquema}, public`));

// Única puerta de acceso a la BD: texto SQL fijo + arreglo de parámetros ($1, $2...).
// El driver envía los valores por separado (protocolo extendido), por lo que
// una entrada del usuario nunca se interpreta como SQL.
function query(texto, parametros = []) {
  return pool.query(texto, parametros);
}

module.exports = { query, pool };
