/**
 * Utilitário centralizado de persistência de rascunhos no localStorage com expiração (TTL)
 * e versionamento de schema.
 *
 * REGRAS DE SEGURANÇA:
 * - Opera exclusivamente em chaves de rascunho (`sportconnect:draft:*` e chaves legadas de rascunho).
 * - NUNCA toca em chaves de autenticação do Supabase (`sb-*`), sessão ou preferências globais de tema.
 */

export const DRAFT_SCHEMA_VERSION = 2;
export const DRAFT_KEY_PREFIX = "sportconnect:draft:";

const LEGACY_EXACT_DRAFT_KEYS = ["sportconnect_tournament_draft"];
const LEGACY_DRAFT_PREFIX = "sportconnect_draft_";

export const DRAFT_TTL_MS = {
  /** 24 horas para o assistente de criação de torneio */
  TOURNAMENT: 24 * 60 * 60 * 1000,
  /** 2 horas para formulários rápidos (inscrição de atleta/dupla/equipe) */
  REGISTRATION: 2 * 60 * 60 * 1000,
} as const;

export interface StoredDraftEnvelope<T> {
  version: number;
  savedAt: number;
  expiresAt: number;
  data: T;
}

export function getTournamentDraftKey(sportType: string): string {
  const normalized = String(sportType || "DOMINO").toLowerCase().trim();
  return `${DRAFT_KEY_PREFIX}new-tournament:${normalized}`;
}

export function getRegistrationDraftKey(tournamentId: string): string {
  return `${DRAFT_KEY_PREFIX}registration:${String(tournamentId || "").trim()}`;
}

function isValidEnvelope<T>(raw: unknown, now: number): raw is StoredDraftEnvelope<T> {
  if (!raw || typeof raw !== "object") return false;
  const env = raw as Partial<StoredDraftEnvelope<T>>;
  if (env.version !== DRAFT_SCHEMA_VERSION) return false;
  if (typeof env.savedAt !== "number" || typeof env.expiresAt !== "number") return false;
  if (!Number.isFinite(env.expiresAt) || now > env.expiresAt) return false;
  if (env.data === undefined || env.data === null || typeof env.data !== "object") return false;
  return true;
}

export function saveDraft<T>(key: string, data: T, ttlMs: number): void {
  if (typeof window === "undefined" || !key) return;
  try {
    const now = Date.now();
    const envelope: StoredDraftEnvelope<T> = {
      version: DRAFT_SCHEMA_VERSION,
      savedAt: now,
      expiresAt: now + ttlMs,
      data,
    };
    window.localStorage.setItem(key, JSON.stringify(envelope));
  } catch (err) {
    console.warn(`[draftStorage] Erro ao salvar rascunho (${key}):`, err);
  }
}

export function loadDraft<T>(key: string): T | null {
  if (typeof window === "undefined" || !key) return null;
  try {
    const rawStr = window.localStorage.getItem(key);
    if (!rawStr) return null;

    const parsed = JSON.parse(rawStr);
    if (!isValidEnvelope<T>(parsed, Date.now())) {
      window.localStorage.removeItem(key);
      return null;
    }

    return parsed.data;
  } catch {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

export function removeDraft(key: string): void {
  if (typeof window === "undefined" || !key) return;
  try {
    window.localStorage.removeItem(key);
  } catch (err) {
    console.warn(`[draftStorage] Erro ao remover rascunho (${key}):`, err);
  }
}

/**
 * Varre o localStorage removendo:
 * 1. Chaves legadas de rascunho sem TTL (`sportconnect_tournament_draft`, `sportconnect_draft_*`)
 * 2. Chaves `sportconnect:draft:*` que estejam corrompidas, com versão antiga ou expiradas.
 *
 * Ignora explicitamente chaves `sb-*`, preferências de tema e caches de runtime (`sc_*`).
 */
export function cleanExpiredDrafts(): void {
  if (typeof window === "undefined") return;
  try {
    const now = Date.now();
    const keysToRemove: string[] = [];

    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key) continue;

      if (key.startsWith("sb-")) continue;

      if (LEGACY_EXACT_DRAFT_KEYS.includes(key) || key.startsWith(LEGACY_DRAFT_PREFIX)) {
        keysToRemove.push(key);
        continue;
      }

      if (key.startsWith(DRAFT_KEY_PREFIX)) {
        const rawStr = window.localStorage.getItem(key);
        if (!rawStr) {
          keysToRemove.push(key);
          continue;
        }
        try {
          const parsed = JSON.parse(rawStr);
          if (!isValidEnvelope(parsed, now)) {
            keysToRemove.push(key);
          }
        } catch {
          keysToRemove.push(key);
        }
      }
    }

    keysToRemove.forEach((k) => {
      try {
        window.localStorage.removeItem(k);
      } catch {
        // ignore
      }
    });
  } catch (err) {
    console.warn("[draftStorage] Erro durante limpeza de rascunhos expirados:", err);
  }
}
