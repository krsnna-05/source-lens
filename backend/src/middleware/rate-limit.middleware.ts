import Redis from 'ioredis';
import rateLimit, { Options } from 'express-rate-limit';
import { RedisReply, RedisStore } from 'rate-limit-redis';
import config from '../config/config';

const redis = new Redis({
  host: config.redis.host,
  port: config.redis.port,
  // Fail fast when Redis is down so requests are not held while it reconnects.
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});

redis.on('error', (err: Error) => {
  console.error(`[rate-limit] redis error: ${err.message}`);
});

function createLimiter(name: string, max: number, windowMs = config.rateLimit.windowMs) {
  const options: Partial<Options> = {
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // Availability over strictness: if Redis is unreachable, let requests through.
    passOnStoreError: true,
    store: new RedisStore({
      prefix: `rl:${name}:`,
      sendCommand: (command: string, ...args: string[]) =>
        redis.call(command, ...args) as Promise<RedisReply>,
    }),
    handler: (req, res, _next, opts) => {
      console.warn(`[rate-limit] ${name} limit hit ip=${req.ip} path=${req.originalUrl}`);
      res.status(opts.statusCode).json({
        detail: 'Too many requests. Please slow down and try again later.',
      });
    },
  };
  return rateLimit(options);
}

const { apiMax, authMax, heavyMax, importMax } = config.rateLimit;

/** Baseline limit for every /api request. */
export const apiLimiter = createLimiter('api', apiMax);

/** Stricter limit on login/refresh endpoints to slow credential and token abuse. */
export const authLimiter = createLimiter('auth', authMax);

/** Search and chat hit embeddings and the LLM, so they are the costly endpoints. */
export const heavyLimiter = createLimiter('heavy', heavyMax, 60 * 1000);

/** Importing a repository queues a clone + index job. */
export const importLimiter = createLimiter('import', importMax, 60 * 60 * 1000);
