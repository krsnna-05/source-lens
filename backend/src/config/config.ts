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
  ollama: {
    baseUrl: string;
    embeddingModel: string;
  };
  openrouter: {
    apiKey: string;
    model: string;
  };
  corsOrigins: string[];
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
  ollama: {
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    embeddingModel: process.env.OLLAMA_EMBEDDING_MODEL || 'qwen3-embedding:0.6b',
  },
  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.OPENROUTER_MODEL || 'nvidia/nemotron-3-super-120b-a12b:free',
  },
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000').split(','),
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
