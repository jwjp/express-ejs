// modules/db.js

import mysql from 'mysql2/promise';
import { createLogger } from '#utils/logger'
import dotenv from 'dotenv';
dotenv.config();

let pool = null;

// logging - !SELECT
const logQuery = (query) => {
  // Values are never logged because they can contain credentials and personal data.
  if (process.env.QUERY_LOG_ENABLED === 'true' && !query.trim().toUpperCase().startsWith('SELECT')) {
    createLogger('query').info(query);
  }
};

// connection wrapper
const wrapConnection = (conn) => {
  if (conn.isWrapped) {
    return conn;
  }

  const originalExecute = conn.execute.bind(conn);
  conn.execute = async (...args) => {
    logQuery(args[0]);
    return originalExecute(...args);
  };

  conn.isWrapped = true;
  return conn;
};

const getPool = () => {
  if (!pool) {
    pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_DATABASE,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      connectionLimit: 10,
      waitForConnections: true,
      enableKeepAlive: true,
      charset: 'utf8mb4',
      timezone: '+09:00',
      dateStrings: true
    });
  }
  return pool;
};

const db = async (sql, params = []) => {
  const conn = await getPool().getConnection();
  const wrappedConn = wrapConnection(conn);
  try {
    const [rows] = await wrappedConn.execute(sql, params);
    return rows;
  } finally {
    conn.release();
  }
};

const transaction = async (callback) => {
  const conn = await getPool().getConnection();
  const wrappedConn = wrapConnection(conn);
  await wrappedConn.beginTransaction();

  try {
    const result = await callback(wrappedConn);
    await wrappedConn.commit();
    return result;
  } catch (err) {
    await wrappedConn.rollback();
    throw err;
  } finally {
    conn.release();
  }
};

const closePool = async () => {
  if (!pool) {
    return;
  }
  await pool.end();
  pool = null;
};

export { closePool, db, transaction }
