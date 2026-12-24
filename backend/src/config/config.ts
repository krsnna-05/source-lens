import dotenv from 'dotenv';

dotenv.config();

interface Config {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  chroma: {
    host: string;
    port: number;
    ssl: boolean;
  };
  embedding: {
    provider: 'voyage' | 'ollama';
    voyage: {
      apiKey: string;
      model: string;
    };
  };
  ollama: {
    baseUrl: string;
    embeddingModel: string;
  };
  openrouter: {
    apiKey: string;
    model: string;
  };
  corsOrigins: string[];
  trustProxy: number | boolean;
  redis: {
    host: string;
    port: number;
  };
  rateLimit: {
    windowMs: number;
    apiMax: number;
    authMax: number;
    heavyMax: number;
    importMax: number;
  };
  github: {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  };
  jwt: {
    secret: string;
    algorithm: 'HS256';
    accessExpirationHours: number;
    refreshExpirationDays: number;
  };
}

const config: Config = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  chroma: {
    host: process.env.CHROMA_HOST || 'localhost',
    port: Number(process.env.CHROMA_PORT) || 8000,
    ssl: process.env.CHROMA_SSL === 'true',
  },
  embedding: {
    provider: process.env.EMBEDDING_PROVIDER === 'ollama' ? 'ollama' : 'voyage',
    voyage: {
      apiKey: process.env.VOYAGE_API_KEY || '',
      model: process.env.VOYAGE_EMBEDDING_MODEL || 'voyage-code-3',
    },
  },
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL || 'qwen3-embedding:0.6b',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3-super-120b-a12b:free',
  },
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
  // Number of reverse-proxy hops in front of the app; 0 = none (use socket IP).
  trustProxy: Number(process.env.TRUST_PROXY_HOPS) || false,
  redis: {
    host: process.env.REDIS_HOST || '127.0.0.1',
    port: Number(process.env.REDIS_PORT) || 6379,
  },
  rateLimit: {
    windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
    apiMax: Number(process.env.RATE_LIMIT_API_MAX) || 300,
    authMax: Number(process.env.RATE_LIMIT_AUTH_MAX) || 20,
    heavyMax: Number(process.env.RATE_LIMIT_HEAVY_MAX) || 30,
    importMax: Number(process.env.RATE_LIMIT_IMPORT_MAX) || 10,
  },
  github: {
    clientId: process.env.GITHUB_CLIENT_ID || '',
    clientSecret: process.env.GITHUB_CLIENT_SECRET || '',
    redirectUri: process.env.GITHUB_REDIRECT_URI || 'http://localhost:3000/auth/callback',
  },
  jwt: {
    secret: process.env.JWT_SECRET_KEY || '',
    algorithm: 'HS256',
    accessExpirationHours: Number(process.env.JWT_EXPIRATION_HOURS) || 24,
    refreshExpirationDays: Number(process.env.JWT_REFRESH_EXPIRATION_DAYS) || 7,
  },
};

export default config;
