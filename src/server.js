require('dotenv').config();
const app = require('./app');
const { pool } = require('./config/db');

// PORT lo asigna el hosting (Render); APP_PORT se usa en local
const puerto = Number(process.env.PORT || process.env.APP_PORT || 3000);

pool.query('SELECT 1')
  .then(() => {
    app.listen(puerto, () => console.log(`Servidor en http://localhost:${puerto}`));
  })
  .catch((err) => {
    console.error('No fue posible conectar a PostgreSQL. Revise el archivo .env:', err.message);
    process.exit(1);
  });
