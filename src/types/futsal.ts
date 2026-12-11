import { Match, Tournament } from "@/types";

export type FutsalPeriod = "1T" | "2T" | "ET1" | "ET2" | "PEN";

export type FutsalTeamSide = "A" | "B";

export interface FutsalPlayer {
  id: string;
  name: string;
  number: string; // "0" a "99" ou "" se ainda não definido
  isCaptain?: boolean;
  isGoalkeeper?: boolean;
  isExtra?: boolean;
  userId?: string | null;
  email?: string | null;
}

export type FutsalEventType =
  | "GOAL"
  | "OWN_GOAL"
  | "YELLOW_CARD"
  | "RED_CARD"
  | "SECOND_YELLOW_RED"
  | "TIMEOUT";

export interface FutsalEvent {
  id: string;
  type: FutsalEventType;
  /**
   * Para GOAL / CARD / TIMEOUT: lado da equipe do evento.
   * Para OWN_GOAL: lado da equipe BENEFICIADA pelo gol (a que pontua no placar),
   * enquanto `authorTeam` indica o lado do jogador que marcou contra (opcional).
   */
  team: FutsalTeamSide;
  authorTeam?: FutsalTeamSide;
  period: FutsalPeriod;
  minute?: string;
  playerId?: string | null;
  playerName?: string | null;
  playerNumber?: string | null;
  createdAt: string;
}

export interface FutsalPeriodCounter {
  p1: number;
  p2: number;
  et?: number;
}

export interface FutsalTimeoutEntry {
  used: boolean;
  minute?: string;
}

export interface FutsalTimeoutState {
  p1: FutsalTimeoutEntry;
  p2: FutsalTimeoutEntry;
}

export interface FutsalOfficials {
  kickoffTeam?: FutsalTeamSide | "";
  referee1?: string;
  referee2?: string;
  scorekeeper?: string;
  timekeeper?: string;
  coachA?: string;
  coachB?: string;
  venue?: string;
  notes?: string;
}

export interface FutsalMatchData {
  currentPeriod: FutsalPeriod;
  rosters: {
    A: FutsalPlayer[];
    B: FutsalPlayer[];
  };
  events: FutsalEvent[];
  fouls: {
    A: FutsalPeriodCounter;
    B: FutsalPeriodCounter;
  };
  timeouts: {
    A: FutsalTimeoutState;
    B: FutsalTimeoutState;
  };
  officials: FutsalOfficials;
  updatedAt?: string;
}

export interface FutsalResolvedRules {
  periods: number;
  periodDurationMinutes: number;
  foulLimit: number;
  timeoutsPerPeriod: number;
  hasExtraTime: boolean;
  extraTimeDurationMinutes: number;
  hasPenalties: boolean;
  isKnockoutPhase: boolean;
  summaryText: string;
}

export interface FutsalPlayerDiscipline {
  yellows: number;
  reds: number;
  hasSecondYellow: boolean;
  isExpelled: boolean;
}

/**
 * Normaliza o tipo de modalidade para checar estritamente se é Futsal.
 */
export function isFutsalSport(sport?: string | null): boolean {
  if (!sport) return false;
  const normalized = String(sport)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
  return normalized === "FUTSAL";
}

export function isFutsalKnockoutPhase(
  phase?: string | null,
  groupName?: string | null
): boolean {
  if (groupName && String(groupName).trim().length > 0) return false;
  const p = String(phase || "").trim().toUpperCase();
  if (!p) return false;
  if (p === "GROUP_STAGE" || p.startsWith("GROUP")) return false;
  return true;
}

export function formatFutsalPeriodLabel(period: FutsalPeriod): string {
  switch (period) {
    case "1T":
      return "1º Tempo";
    case "2T":
      return "2º Tempo";
    case "ET1":
      return "Prorr. 1ºT";
    case "ET2":
      return "Prorr. 2ºT";
    case "PEN":
      return "Pênaltis";
    default:
      return "1º Tempo";
  }
}

export function formatFutsalPeriodShort(period: FutsalPeriod): string {
  switch (period) {
    case "1T":
      return "1ºT";
    case "2T":
      return "2ºT";
    case "ET1":
      return "P1";
    case "ET2":
      return "P2";
    case "PEN":
      return "PEN";
    default:
      return "1ºT";
  }
}

/**
 * Resolve as regras dinâmicas de Futsal a partir das configurações do torneio
 * (`match_rules` e `phase_exceptions`), aplicando fallbacks oficiais quando ausentes.
 */
export function resolveFutsalRules(
  tournament?: Tournament | null,
  matchPhase?: string | null,
  groupName?: string | null
): FutsalResolvedRules {
  const rawRules: Record<string, any> =
    (tournament?.match_rules && typeof tournament.match_rules === "object"
      ? tournament.match_rules
      : {}) || {};

  const rawExceptions: Record<string, any> =
    (tournament?.phase_exceptions && typeof tournament.phase_exceptions === "object"
      ? tournament.phase_exceptions
      : rawRules.overrides && typeof rawRules.overrides === "object"
      ? rawRules.overrides
      : {}) || {};

  const phaseKey = String(matchPhase || "").trim().toLowerCase();
  const phaseOverride: Record<string, any> =
    rawExceptions[phaseKey] ||
    rawExceptions[String(matchPhase || "").trim().toUpperCase()] ||
    (phaseKey.includes("semi") ? rawExceptions["semi_finals"] || rawExceptions["semi_final"] || rawExceptions["semifinal"] : null) ||
    (phaseKey === "final" ? rawExceptions["final"] : null) ||
    (phaseKey.includes("quarter") || phaseKey.includes("quarta") ? rawExceptions["quarter_finals"] || rawExceptions["quartas"] : null) ||
    {};

  const pickNumber = (overrideVal: any, baseVal: any, fallback: number, min = 1) => {
    const parsedOverride = Number(overrideVal);
    if (Number.isFinite(parsedOverride) && parsedOverride >= min) return parsedOverride;
    const parsedBase = Number(baseVal);
    if (Number.isFinite(parsedBase) && parsedBase >= min) return parsedBase;
    return fallback;
  };

  const pickBool = (overrideVal: any, baseVal: any, fallback: boolean) => {
    if (typeof overrideVal === "boolean") return overrideVal;
    if (typeof baseVal === "boolean") return baseVal;
    return fallback;
  };

  const periods = pickNumber(
    phaseOverride.halves_count ?? phaseOverride.halvesCount ?? phaseOverride.periods,
    rawRules.halves_count ?? rawRules.halvesCount ?? rawRules.periods,
    2,
    1
  );

  const periodDurationMinutes = pickNumber(
    phaseOverride.half_duration_minutes ??
      phaseOverride.halfDurationMinutes ??
      phaseOverride.periodDurationMinutes,
    rawRules.half_duration_minutes ??
      rawRules.halfDurationMinutes ??
      rawRules.periodDurationMinutes,
    20,
    1
  );

  const foulLimit = pickNumber(
    phaseOverride.foul_limit ?? phaseOverride.foulLimit ?? phaseOverride.max_fouls,
    rawRules.foul_limit ?? rawRules.foulLimit ?? rawRules.max_fouls,
    5,
    1
  );

  const timeoutsPerPeriod = pickNumber(
    phaseOverride.timeouts_per_period ?? phaseOverride.timeoutsPerPeriod,
    rawRules.timeouts_per_period ?? rawRules.timeoutsPerPeriod,
    1,
    0
  );

  const hasExtraTime = pickBool(
    phaseOverride.has_extra_time ?? phaseOverride.hasExtraTime,
    rawRules.has_extra_time ?? rawRules.hasExtraTime,
    false
  );

  const extraTimeDurationMinutes = pickNumber(
    phaseOverride.extra_time_duration ?? phaseOverride.extraTimeDuration,
    rawRules.extra_time_duration ?? rawRules.extraTimeDuration,
    5,
    1
  );

  const hasPenalties = pickBool(
    phaseOverride.has_penalties ?? phaseOverride.hasPenalties,
    rawRules.has_penalties ?? rawRules.hasPenalties,
    true
  );

  const isKnockoutPhase = isFutsalKnockoutPhase(matchPhase, groupName);

  const parts: string[] = [
    `${periods}x ${periodDurationMinutes} min`,
    `Limite ${foulLimit} faltas/período`,
    `${timeoutsPerPeriod} tempo/período`,
  ];

  if (isKnockoutPhase) {
    if (hasExtraTime && hasPenalties) {
      parts.push(`Prorrogação (${extraTimeDurationMinutes}m) + Pênaltis`);
    } else if (hasExtraTime) {
      parts.push(`Prorrogação (${extraTimeDurationMinutes}m)`);
    } else if (hasPenalties) {
      parts.push("Pênaltis se empatado");
    }
  } else {
    parts.push("Empate permitido na fase de grupos");
  }

  return {
    periods,
    periodDurationMinutes,
    foulLimit,
    timeoutsPerPeriod,
    hasExtraTime,
    extraTimeDurationMinutes,
    hasPenalties,
    isKnockoutPhase,
    summaryText: parts.join(" • "),
  };
}

export function createEmptyFutsalData(defaultVenue?: string): FutsalMatchData {
  return {
    currentPeriod: "1T",
    rosters: {
      A: [],
      B: [],
    },
    events: [],
    fouls: {
      A: { p1: 0, p2: 0, et: 0 },
      B: { p1: 0, p2: 0, et: 0 },
    },
    timeouts: {
      A: { p1: { used: false, minute: "" }, p2: { used: false, minute: "" } },
      B: { p1: { used: false, minute: "" }, p2: { used: false, minute: "" } },
    },
    officials: {
      kickoffTeam: "",
      referee1: "",
      referee2: "",
      scorekeeper: "",
      timekeeper: "",
      coachA: "",
      coachB: "",
      venue: defaultVenue || "",
      notes: "",
    },
  };
}

export function extractFutsalData(
  match?: Match | Record<string, any> | null,
  defaultVenue?: string
): FutsalMatchData {
  const base = createEmptyFutsalData(defaultVenue);
  if (!match) return base;

  let rawDetails: any = match.details;
  if (typeof rawDetails === "string") {
    try {
      rawDetails = JSON.parse(rawDetails);
    } catch {
      rawDetails = {};
    }
  }

  const rawFutsal =
    rawDetails && typeof rawDetails === "object" && rawDetails.futsal && typeof rawDetails.futsal === "object"
      ? rawDetails.futsal
      : null;

  if (!rawFutsal) return base;

  const normalizePlayers = (list: any): FutsalPlayer[] => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((p) => p && typeof p === "object")
      .map((p, idx) => ({
        id: String(p.id || `player-${idx}`),
        name: String(p.name || "").trim() || `Atleta ${idx + 1}`,
        number: p.number !== undefined && p.number !== null ? String(p.number) : "",
        isCaptain: Boolean(p.isCaptain),
        isGoalkeeper: Boolean(p.isGoalkeeper),
        isExtra: Boolean(p.isExtra),
        userId: p.userId ?? null,
        email: p.email ?? null,
      }));
  };

  const normalizeEvents = (list: any): FutsalEvent[] => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((e) => e && typeof e === "object" && e.type && (e.team === "A" || e.team === "B"))
      .map((e, idx) => ({
        id: String(e.id || `evt-${idx}`),
        type: e.type as FutsalEventType,
        team: e.team as FutsalTeamSide,
        authorTeam: e.authorTeam === "A" || e.authorTeam === "B" ? e.authorTeam : undefined,
        period: (["1T", "2T", "ET1", "ET2", "PEN"].includes(e.period) ? e.period : "1T") as FutsalPeriod,
        minute: e.minute ? String(e.minute) : "",
        playerId: e.playerId ?? null,
        playerName: e.playerName ?? null,
        playerNumber: e.playerNumber !== undefined && e.playerNumber !== null ? String(e.playerNumber) : null,
        createdAt: String(e.createdAt || new Date().toISOString()),
      }));
  };

  const normalizeFouls = (f: any): FutsalPeriodCounter => ({
    p1: Math.max(0, Number(f?.p1 ?? 0) || 0),
    p2: Math.max(0, Number(f?.p2 ?? 0) || 0),
    et: Math.max(0, Number(f?.et ?? 0) || 0),
  });

  const normalizeTimeouts = (t: any): FutsalTimeoutState => ({
    p1: {
      used: Boolean(t?.p1?.used),
      minute: t?.p1?.minute ? String(t.p1.minute) : "",
    },
    p2: {
      used: Boolean(t?.p2?.used),
      minute: t?.p2?.minute ? String(t.p2.minute) : "",
    },
  });

  const validPeriod: FutsalPeriod = ["1T", "2T", "ET1", "ET2", "PEN"].includes(
    rawFutsal.currentPeriod
  )
    ? rawFutsal.currentPeriod
    : "1T";

  return {
    currentPeriod: validPeriod,
    rosters: {
      A: normalizePlayers(rawFutsal.rosters?.A),
      B: normalizePlayers(rawFutsal.rosters?.B),
    },
    events: normalizeEvents(rawFutsal.events),
    fouls: {
      A: normalizeFouls(rawFutsal.fouls?.A),
      B: normalizeFouls(rawFutsal.fouls?.B),
    },
    timeouts: {
      A: normalizeTimeouts(rawFutsal.timeouts?.A),
      B: normalizeTimeouts(rawFutsal.timeouts?.B),
    },
    officials: {
      kickoffTeam:
        rawFutsal.officials?.kickoffTeam === "A" || rawFutsal.officials?.kickoffTeam === "B"
          ? rawFutsal.officials.kickoffTeam
          : "",
      referee1: String(rawFutsal.officials?.referee1 || ""),
      referee2: String(rawFutsal.officials?.referee2 || ""),
      scorekeeper: String(rawFutsal.officials?.scorekeeper || ""),
      timekeeper: String(rawFutsal.officials?.timekeeper || ""),
      coachA: String(rawFutsal.officials?.coachA || ""),
      coachB: String(rawFutsal.officials?.coachB || ""),
      venue: String(rawFutsal.officials?.venue || defaultVenue || ""),
      notes: String(rawFutsal.officials?.notes || ""),
    },
    updatedAt: rawFutsal.updatedAt ? String(rawFutsal.updatedAt) : undefined,
  };
}

/**
 * Calcula a situação disciplinar de um jogador específico a partir dos eventos da súmula.
 */
export function computeFutsalPlayerDiscipline(
  events: FutsalEvent[],
  team: FutsalTeamSide,
  playerId?: string | null,
  playerName?: string | null
): FutsalPlayerDiscipline {
  let yellows = 0;
  let reds = 0;
  let hasSecondYellow = false;

  for (const evt of events) {
    if (evt.team !== team) continue;
    const matchById = playerId && evt.playerId && evt.playerId === playerId;
    const matchByName =
      !playerId &&
      playerName &&
      evt.playerName &&
      evt.playerName.trim().toLowerCase() === playerName.trim().toLowerCase();
    if (!matchById && !matchByName) continue;

    if (evt.type === "YELLOW_CARD") yellows++;
    else if (evt.type === "SECOND_YELLOW_RED") {
      yellows++;
      reds++;
      hasSecondYellow = true;
    } else if (evt.type === "RED_CARD") {
      reds++;
    }
  }

  return {
    yellows,
    reds,
    hasSecondYellow: hasSecondYellow || yellows >= 2,
    isExpelled: reds > 0 || yellows >= 2,
  };
}

/**
 * Recalcula o placar total (gols) a partir da lista de eventos de gol (`GOAL` e `OWN_GOAL`).
 */
export function recalculateFutsalGoals(events: FutsalEvent[]): {
  scoreA: number;
  scoreB: number;
} {
  let scoreA = 0;
  let scoreB = 0;
  for (const evt of events) {
    if (evt.type === "GOAL" || evt.type === "OWN_GOAL") {
      if (evt.team === "A") scoreA++;
      else if (evt.team === "B") scoreB++;
    }
  }
  return { scoreA, scoreB };
}
