// modules/logger.js

import winston from 'winston';
import winstonDaily from 'winston-daily-rotate-file';
import path from 'path';
import cluster from 'cluster';

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(info => {
    const { timestamp, level, message } = info;
    const workerId = cluster.isWorker ? `worker${cluster.worker.id}` : 'master';
    const splatMessages = (info[Symbol.for('splat')] || [])
      .map(arg => (typeof arg === 'object' && arg !== null) ? JSON.stringify(arg) : arg)
      .join(' ');
    return `${timestamp} [${workerId}] ${level.toUpperCase()}: ${message} ${splatMessages}`.trim();
  })
);

const isTest = process.env.NODE_ENV === 'test';

const transports = [
  new winston.transports.Console({ silent: isTest })
];

if (!isTest) {
  transports.push(
    new winstonDaily({
      level: 'info',
      datePattern: 'YYYY-MM-DD',
      dirname: 'logs',
      filename: '%DATE%.log',
      maxFiles: '14d',
      zippedArchive: true
    }),
    new winstonDaily({
      level: 'error',
      datePattern: 'YYYY-MM-DD',
      dirname: 'logs',
      filename: '%DATE%.error.log',
      maxFiles: '14d',
      zippedArchive: true
    })
  );
}

const logger = winston.createLogger({
  format: logFormat,
  transports
});

// create logger with file
const createLogger = (folder) => {
  if (isTest) {
    return winston.createLogger({
      silent: true,
      transports: [new winston.transports.Console({ silent: true })]
    });
  }

  return winston.createLogger({
    format: logFormat,
    transports: [
      new winstonDaily({
        dirname: path.join(process.cwd(), 'logs', folder),
        filename: `${folder}_%DATE%.log`,
        datePattern: 'YYYYMMDD',
        zippedArchive: true,
        maxSize: '20m',
        maxFiles: '14d'
      })
    ]
  });
}

export { logger, createLogger };