import type { SupabaseConfig } from '../types';
import { getSupabaseClient } from './supabaseClient';
import { isValidUuid } from './supabaseTables';

const EDGE_FUNCTION_NAME = 'assinar-upload-foto';
const MANAGED_R2_KEY_REGEX = /^receitas\/[a-zA-Z0-9_-]{1,100}\/[0-9]{10,16}\.(jpg|jpeg|png|webp)$/i;
const MANAGED_R2_PATH_REGEX = /\/(receitas\/[a-zA-Z0-9_-]{1,100}\/[0-9]{10,16}\.(?:jpg|jpeg|png|webp))(?:$|\?|#)/i;

export interface R2UploadResult {
  ok: boolean;
  publicUrl?: string;
  key?: string;
  notConfigured?: boolean;
  error?: string;
}

export interface R2DeleteResult {
  ok: boolean;
  error?: string;
}

export function isDataImageUrl(url: string | null | undefined): boolean {
  return Boolean(url && url.trim().startsWith('data:image/'));
}

export function extractManagedR2Key(urlOrKey: string | null | undefined): string | null {
  if (!urlOrKey) return null;
  const trimmed = urlOrKey.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/')) return null;

  if (MANAGED_R2_KEY_REGEX.test(trimmed)) {
    return trimmed;
  }

  if (!/^https?:\/\//i.test(trimmed)) return null;
  const match = MANAGED_R2_PATH_REGEX.exec(trimmed);
  if (!match?.[1]) return null;
  try {
    const decoded = decodeURIComponent(match[1]);
    return MANAGED_R2_KEY_REGEX.test(decoded) ? decoded : null;
  } catch {
    return MANAGED_R2_KEY_REGEX.test(match[1]) ? match[1] : null;
  }
}

export function isManagedR2PhotoUrl(url: string | null | undefined): boolean {
  return Boolean(url && /^https?:\/\//i.test(url.trim()) && extractManagedR2Key(url));
}

export function buildRecipePhotoKey(recipeId: string): string {
  const safeId = recipeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'receita';
  return `receitas/${safeId}/${Date.now()}.jpg`;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Imagem base64 inválida.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64$/i.exec(header.trim());
  const mimeType = mimeMatch ? mimeMatch[1].toLowerCase() : 'image/jpeg';

  const binaryStr = atob(base64);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function getEdgeFunctionUrl(config: SupabaseConfig): string {
  return `${config.supabaseUrl.trim().replace(/\/+$/, '')}/functions/v1/${EDGE_FUNCTION_NAME}`;
}

async function getAccessToken(config: SupabaseConfig): Promise<string | null> {
  const client = getSupabaseClient(config);
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session?.access_token ?? null;
}

/**
 * Solicita URL PUT assinada à Edge Function e envia o Blob comprimido diretamente para o R2.
 * Nunca expõe chaves secretas no navegador.
 */
export async function uploadRecipePhotoToR2(
  config: SupabaseConfig,
  recipeId: string,
  blob: Blob
): Promise<R2UploadResult> {
  const token = await getAccessToken(config);
  if (!token) {
    return {
      ok: false,
      notConfigured: false,
      error: 'Sessão expirada. Faça login novamente para enviar fotos.',
    };
  }

  const contentType =
    blob.type === 'image/png' || blob.type === 'image/webp' ? blob.type : 'image/jpeg';
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const safeId = recipeId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'receita';
  const fileName = `receitas/${safeId}/${Date.now()}.${ext}`;

  let signRes: Response;
  try {
    signRes = await fetch(getEdgeFunctionUrl(config), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: config.supabaseAnonKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action: 'sign_upload',
        fileName,
        contentType,
      }),
    });
  } catch {
    return {
      ok: false,
      notConfigured: true,
      error: 'Não foi possível contactar a função assinar-upload-foto. Mantendo foto em base64.',
    };
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await signRes.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  // Função não implantada (404) ou R2 sem secrets configurados (503) -> fallback seguro em base64
  if (signRes.status === 404 || signRes.status === 503 || body.configured === false) {
    return {
      ok: false,
      notConfigured: true,
      error:
        typeof body.error === 'string' && body.error
          ? body.error
          : 'Cloudflare R2 não está configurado. Foto mantida em base64.',
    };
  }

  if (!signRes.ok || body.ok !== true) {
    return {
      ok: false,
      notConfigured: false,
      error:
        typeof body.error === 'string' && body.error
          ? body.error
          : `Erro ao assinar upload (${signRes.status}).`,
    };
  }

  const uploadUrl = typeof body.uploadUrl === 'string' ? body.uploadUrl : '';
  const publicUrl = typeof body.publicUrl === 'string' ? body.publicUrl : '';

  if (!uploadUrl || !/^https?:\/\//i.test(publicUrl)) {
    return {
      ok: false,
      notConfigured: false,
      error: 'Resposta inválida da função de assinatura.',
    };
  }

  // PUT direto ao bucket R2 usando a URL assinada
  try {
    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
      body: blob,
    });

    if (!putRes.ok) {
      return {
        ok: false,
        notConfigured: false,
        error: `Falha no envio da foto para o R2 (HTTP ${putRes.status}). Verifique o CORS do bucket.`,
      };
    }
  } catch {
    return {
      ok: false,
      notConfigured: false,
      error: 'Falha de rede ou CORS ao enviar a foto para o Cloudflare R2.',
    };
  }

  return { ok: true, publicUrl, key: fileName };
}

/**
 * Exclusão silenciosa e não bloqueante de arquivo gerenciado no R2 (receitas/<id>/<timestamp>.jpg|png|webp).
 */
export async function deleteRecipePhotoFromR2(
  config: SupabaseConfig,
  publicUrlOrKey: string
): Promise<R2DeleteResult> {
  const key = extractManagedR2Key(publicUrlOrKey);
  if (!key) {
    return { ok: false, error: 'Arquivo não gerenciado pelo app.' };
  }

  try {
    const token = await getAccessToken(config);
    if (!token) {
      return { ok: false, error: 'Sessão expirada.' };
    }

    const payload = /^https?:\/\//i.test(publicUrlOrKey.trim())
      ? { action: 'delete', publicUrl: publicUrlOrKey.trim(), key }
      : { action: 'delete', key };

    const res = await fetch(getEdgeFunctionUrl(config), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: config.supabaseAnonKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    let body: Record<string, unknown> = {};
    try {
      body = (await res.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (!res.ok || body.ok !== true) {
      return {
        ok: false,
        error:
          typeof body.error === 'string' && body.error
            ? body.error
            : `Falha ao remover arquivo antigo (${res.status}).`,
      };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: 'Falha de rede ao remover arquivo antigo no R2.' };
  }
}

/**
 * Atualiza exclusivamente o campo foto_url da receita na tabela public.receitas.
 */
export async function updateRecipePhotoUrlInTable(
  config: SupabaseConfig,
  recipeId: string,
  photoUrl: string | null
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };
  if (!isValidUuid(recipeId)) {
    return { ok: false, error: 'ID da receita inválido para atualização em tabela.' };
  }
  const { error } = await client
    .from('receitas')
    .update({
      foto_url: photoUrl || null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', recipeId);

  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}
