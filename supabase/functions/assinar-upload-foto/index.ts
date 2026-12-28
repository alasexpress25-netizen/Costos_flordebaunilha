// Supabase Edge Function: assinar-upload-foto
// Gera URLs PUT assinadas (AWS SigV4) de curta duração para upload direto no Cloudflare R2.
//
// Variáveis de ambiente necessárias (Secrets da Edge Function):
//   R2_ACCOUNT_ID          — ID da conta Cloudflare
//   R2_ACCESS_KEY_ID       — Access Key ID do token S3 do R2
//   R2_SECRET_ACCESS_KEY   — Secret Access Key do token S3 do R2
//   R2_BUCKET              — Nome do bucket R2 (ex.: flor-de-baunilha-fotos)
//   R2_PUBLIC_URL          — URL pública base do bucket (ex.: https://fotos.alastecno.com)
//   ALLOWED_EMAILS         — Emails permitidos separados por vírgula (ex.: fede@...,lais@...)
//   ALLOWED_ORIGINS        — (opcional) Origens CORS extras separadas por vírgula
//
// Nota: SUPABASE_URL e SUPABASE_ANON_KEY já são injetados automaticamente pelo Supabase.
//
// Deploy:
//   supabase functions deploy assinar-upload-foto

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://calculadora.alastecno.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

// Fail-closed fallback caso ALLOWED_EMAILS ainda não tenha sido configurado nos secrets.
const PLACEHOLDER_ALLOWED_EMAILS = ['TU_EMAIL', 'EMAIL_DE_LAIS'];

const ALLOWED_CONTENT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SAFE_KEY_REGEX = /^receitas\/[a-zA-Z0-9_-]{1,100}\/[0-9]{10,16}\.(jpg|jpeg|png|webp)$/i;
const EXPIRES_SECONDS = 300; // 5 minutos

function getAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const extra = raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
}

function getCorsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get('origin') ?? '').trim().replace(/\/+$/, '');
  const allowed = getAllowedOrigins();
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getAllowedEmails(): Set<string> {
  const raw = Deno.env.get('ALLOWED_EMAILS') ?? '';
  const parsed = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  const source = parsed.length > 0 ? parsed : PLACEHOLDER_ALLOWED_EMAILS;
  return new Set(source.map((e) => e.toLowerCase()));
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectPath(path: string): string {
  return path
    .split('/')
    .map((segment) => encodeRfc3986(segment))
    .join('/');
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(message: string): Promise<string> {
  const data = new TextEncoder().encode(message);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array, message: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    key,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
}

async function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string
): Promise<ArrayBuffer> {
  const kSecret = new TextEncoder().encode(`AWS4${secretAccessKey}`);
  const kDate = await hmacSha256(kSecret, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso, // YYYYMMDDTHHMMSSZ
    dateStamp: iso.slice(0, 8), // YYYYMMDD
  };
}

interface R2Env {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
}

function readR2Env(): R2Env | null {
  const accountId = (Deno.env.get('R2_ACCOUNT_ID') ?? '').trim();
  const accessKeyId = (Deno.env.get('R2_ACCESS_KEY_ID') ?? '').trim();
  const secretAccessKey = (Deno.env.get('R2_SECRET_ACCESS_KEY') ?? '').trim();
  const bucket = (Deno.env.get('R2_BUCKET') ?? '').trim();
  const publicUrl = (Deno.env.get('R2_PUBLIC_URL') ?? '').trim().replace(/\/+$/, '');

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

async function createPresignedPutUrl(params: {
  env: R2Env;
  key: string;
  contentType: string;
  expiresSeconds: number;
}): Promise<string> {
  const { env, key, contentType, expiresSeconds } = params;
  const region = 'auto';
  const service = 's3';
  const host = `${env.accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const credential = `${env.accessKeyId}/${credentialScope}`;

  const canonicalUri = `/${encodeRfc3986(env.bucket)}/${encodeObjectPath(key)}`;

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', credential],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSeconds)],
    ['X-Amz-SignedHeaders', 'content-type;host'],
  ];
  queryParams.sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryParams
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const canonicalRequestHash = await sha256Hex(canonicalRequest);
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    canonicalRequestHash,
  ].join('\n');

  const signingKey = await deriveSigningKey(env.secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${host}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function deleteObjectFromR2(env: R2Env, key: string): Promise<Response> {
  const region = 'auto';
  const service = 's3';
  const host = `${env.accountId}.r2.cloudflarestorage.com`;
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const canonicalUri = `/${encodeRfc3986(env.bucket)}/${encodeObjectPath(key)}`;
  const payloadHash = await sha256Hex('');

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'DELETE',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = await deriveSigningKey(env.secretAccessKey, dateStamp, region, service);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${env.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return fetch(`https://${host}${canonicalUri}`, {
    method: 'DELETE',
    headers: {
      Host: host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
  });
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Método não permitido.' }, 405, corsHeaders);
  }

  // 1. Verificar autenticação Supabase (JWT obrigatório)
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, error: 'Login obrigatório.' }, 401, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonResponse({ ok: false, error: 'Ambiente Supabase incompleto.' }, 500, corsHeaders);
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await supabase.auth.getUser();
  const userEmail = (userData?.user?.email ?? '').trim().toLowerCase();
  if (userError || !userEmail) {
    return jsonResponse({ ok: false, error: 'Sessão inválida ou expirada.' }, 401, corsHeaders);
  }

  // 2. Verificar email na lista de permitidos
  const allowedEmails = getAllowedEmails();
  if (!allowedEmails.has(userEmail)) {
    return jsonResponse({ ok: false, error: 'Usuário sem permissão.' }, 403, corsHeaders);
  }

  // 3. Verificar variáveis de ambiente do R2
  const r2Env = readR2Env();
  if (!r2Env) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        error: 'Cloudflare R2 ainda não está configurado nas variáveis da Edge Function.',
      },
      503,
      corsHeaders
    );
  }

  // 4. Ler e validar payload
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'Corpo JSON inválido.' }, 400, corsHeaders);
  }

  const action = String(payload.action ?? 'sign_upload').trim();

  // Exclusão silenciosa/opcional de foto antiga gerenciada pelo app no R2
  if (action === 'delete') {
    let key = String(payload.key ?? '').trim();
    const publicUrl = String(payload.publicUrl ?? '').trim();

    if (!key && publicUrl) {
      const prefix = `${r2Env.publicUrl}/`;
      if (!publicUrl.startsWith(prefix)) {
        return jsonResponse({ ok: false, error: 'URL não pertence ao bucket configurado.' }, 400, corsHeaders);
      }
      const rawKey = publicUrl.slice(prefix.length).split('?')[0].split('#')[0];
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        key = rawKey;
      }
    }

    if (!SAFE_KEY_REGEX.test(key)) {
      return jsonResponse({ ok: false, error: 'Chave de arquivo inválida.' }, 400, corsHeaders);
    }

    try {
      const delRes = await deleteObjectFromR2(r2Env, key);
      if (!delRes.ok && delRes.status !== 404) {
        return jsonResponse({ ok: false, error: `Falha ao remover arquivo (${delRes.status}).` }, 502, corsHeaders);
      }
      return jsonResponse({ ok: true, deleted: key }, 200, corsHeaders);
    } catch (err) {
      return jsonResponse(
        { ok: false, error: err instanceof Error ? err.message : 'Erro ao excluir no R2.' },
        502,
        corsHeaders
      );
    }
  }

  // Geração de URL PUT assinada
  const fileName = String(payload.fileName ?? '').trim();
  const contentType = String(payload.contentType ?? 'image/jpeg').trim().toLowerCase();

  if (!SAFE_KEY_REGEX.test(fileName)) {
    return jsonResponse(
      {
        ok: false,
        error: 'Nome de arquivo inválido. Esperado: receitas/<id>/<timestamp>.jpg',
      },
      400,
      corsHeaders
    );
  }

  if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
    return jsonResponse(
      { ok: false, error: 'Tipo de imagem não permitido. Use JPG, PNG ou WebP.' },
      400,
      corsHeaders
    );
  }

  try {
    const uploadUrl = await createPresignedPutUrl({
      env: r2Env,
      key: fileName,
      contentType,
      expiresSeconds: EXPIRES_SECONDS,
    });
    const publicUrl = `${r2Env.publicUrl}/${encodeObjectPath(fileName)}`;

    return jsonResponse(
      {
        ok: true,
        configured: true,
        key: fileName,
        uploadUrl,
        publicUrl,
        contentType,
        expiresIn: EXPIRES_SECONDS,
      },
      200,
      corsHeaders
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Erro ao assinar URL.' },
      500,
      corsHeaders
    );
  }
});
