import type { SupabaseConfig } from '../types';

/**
 * Configuração do Supabase.
 * Prioriza variáveis de ambiente embutidas no build (VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY),
 * com fallback para o que estiver salvo em Configurações neste aparelho.
 * Use apenas a chave publicável (anon). Nunca coloque service_role no front-end.
 */
const ENV_SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const ENV_SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const ENV_SUPABASE_CONFIG: SupabaseConfig = {
  supabaseUrl: ENV_SUPABASE_URL,
  supabaseAnonKey: ENV_SUPABASE_ANON_KEY,
};

export const HAS_ENV_SUPABASE_CONFIG = Boolean(ENV_SUPABASE_URL && ENV_SUPABASE_ANON_KEY);

export const DEFAULT_SUPABASE_CONFIG: SupabaseConfig = {
  ...ENV_SUPABASE_CONFIG,
};

export const STORAGE_KEYS = {
  APP_DATA: 'flor_baunilha_data_v2',
  SUPABASE_CONFIG: 'flor_baunilha_supabase_config_v1',
  SERVER_UPDATED_AT: 'flor_baunilha_server_updated_at_v1',
};

export const SUPABASE_TABLE = 'flor_calculadora';
export const SUPABASE_ROW_ID = 1;
export const DATA_SCHEMA_VERSION = 2;
