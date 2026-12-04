const sql = require('mssql');
require('dotenv').config();

const required = ['DB_USER', 'DB_PASSWORD', 'DB_SERVER', 'DB_NAME'];
const missing = required.filter(name => !process.env[name]);

if (missing.length) {
  throw new Error(`Missing database configuration: ${missing.join(', ')}`);
}

const config = {
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  server: process.env.DB_SERVER,
  database: process.env.DB_NAME,
  connectionTimeout: 5000,
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000
  },
  options: {
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false'
  }
};

let poolPromise;

function getPool() {
  if (!poolPromise) {
    poolPromise = new sql.ConnectionPool(config)
      .connect()
      .then(pool => {
        console.log(`Connected to MS SQL Server (${process.env.DB_NAME})`);
        return pool;
      })
      .catch(error => {
        poolPromise = null;
        console.error('Database connection failed:', error.message);
        throw error;
      });
  }
  return poolPromise;
}

module.exports = { sql, getPool };
