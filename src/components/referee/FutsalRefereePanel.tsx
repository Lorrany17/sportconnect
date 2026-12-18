"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Match, Team, Tournament } from "@/types";
import {
  FutsalEvent,
  FutsalMatchData,
  FutsalPeriod,
  FutsalPlayer,
  FutsalTeamSide,
  computeFutsalPlayerDiscipline,
  createEmptyFutsalData,
  extractFutsalData,
  formatFutsalPeriodLabel,
  formatFutsalPeriodShort,
  recalculateFutsalGoals,
  resolveFutsalRules,
} from "@/types/futsal";
import { useTournament } from "@/context/TournamentContext";
import { supabase } from "@/lib/supabase";
import { formatPhaseName } from "@/utils/formatMap";
import { completeMatchAction, resetMatchAction } from "@/app/actions/bracket";
import FutsalPrintSheet from "@/components/referee/FutsalPrintSheet";
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  CloudOff,
  FileText,
  Lock,
  Play,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Shield,
  Timer,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  X,
} from "lucide-react";

export interface FutsalRefereePanelProps {
  tournamentId?: string;
  matches: Match[];
  onStartMatch?: (matchId: string) => void;
  onFinishMatch?: (matchId: string, winnerId: string) => Promise<void> | void;
  onResetMatch?: (matchId: string) => Promise<void> | void;
  isReadOnly?: boolean;
}

type SyncStatus = "IDLE" | "SAVING" | "SYNCED" | "ERROR";

interface QuickModalState {
  type: "GOAL" | "YELLOW_CARD" | "RED_CARD";
  team: FutsalTeamSide;
}

function makeUid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getMatchDbId(m: Match): string {
  return String((m as any).uuid || (m as any).db_id || m.id || "");
}

function getTeamId(m: Match, side: FutsalTeamSide): string {
  if (side === "A") {
    return String(m.teamA?.id || m.team_a_id || m.team1_id || "");
  }
  return String(m.teamB?.id || m.team_b_id || m.team2_id || "");
}

function getTeamName(m: Match, side: FutsalTeamSide, teamsMap: Map<string, Team>): string {
  const id = getTeamId(m, side);
  const fromMatch = side === "A" ? m.teamA?.name : m.teamB?.name;
  if (fromMatch && fromMatch !== "A definir" && fromMatch !== "TBD") return fromMatch;
  if (id && teamsMap.has(id)) return teamsMap.get(id)!.name;
  return "A definir";
}

function sortMatchesForLiveReferee(list: Match[]): Match[] {
  const statusRank = (status?: string) => {
    const s = String(status || "").toUpperCase();
    if (s === "LIVE" || s === "IN_PROGRESS") return 0;
    if (s === "COMPLETED" || s === "FINISHED") return 2;
    return 1;
  };

  return [...list].sort((a, b) => {
    const rA = statusRank(a.status);
    const rB = statusRank(b.status);
    if (rA !== rB) return rA - rB;

    // Dentro de pendentes/ao vivo, exibe eliminatórias antes de grupos quando ambos existem
    const koA = !a.group_name && String(a.phase || "").toUpperCase() !== "GROUP_STAGE" ? 0 : 1;
    const koB = !b.group_name && String(b.phase || "").toUpperCase() !== "GROUP_STAGE" ? 0 : 1;
    if (rA < 2 && koA !== koB) return koA - koB;

    const roundA = Number(a.round || 0);
    const roundB = Number(b.round || 0);
    if (roundA !== roundB) return roundA - roundB;

    const ordA = Number(a.match_order ?? a.tableNumber ?? 0);
    const ordB = Number(b.match_order ?? b.tableNumber ?? 0);
    return ordA - ordB;
  });
}

export default function FutsalRefereePanel({
  tournamentId: propTournamentId,
  matches: propMatches,
  onStartMatch,
  onResetMatch,
  isReadOnly = false,
}: FutsalRefereePanelProps) {
  const context = useTournament();
  const activeTournamentId =
    propTournamentId ||
    context?.currentTournament?.id ||
    context?.currentTournamentId ||
    "";
  const tournament: Tournament | null =
    (context?.currentTournament as Tournament | null) || null;

  const [directMatches, setDirectMatches] = useState<Match[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("");
  const [optimisticMatches, setOptimisticMatches] = useState<Record<string, Match>>({});
  const optimisticMatchesRef = useRef<Record<string, Match>>({});

  // Controle de sincronização otimista e debounce (update de linha única)
  const saveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const inFlightSavesRef = useRef<Record<string, boolean>>({});
  const queuedSaveRef = useRef<Record<string, Match>>({});
  const mutationVersionRef = useRef<Record<string, number>>({});
  const lastMutationTimeRef = useRef<Record<string, number>>({});
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("IDLE");
  const [lastFailedMatch, setLastFailedMatch] = useState<Match | null>(null);

  // Estados de UI da súmula
  const [isFinishing, setIsFinishing] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [showRostersPanel, setShowRostersPanel] = useState(false);
  const [showOfficialsPanel, setShowOfficialsPanel] = useState(false);
  const [loadingRosterForMatch, setLoadingRosterForMatch] = useState<string | null>(null);
  const autoLoadedRostersRef = useRef<Record<string, boolean>>({});

  // Inputs para adicionar atleta avulso
  const [extraPlayerNameA, setExtraPlayerNameA] = useState("");
  const [extraPlayerNumA, setExtraPlayerNumA] = useState("");
  const [extraPlayerNameB, setExtraPlayerNameB] = useState("");
  const [extraPlayerNumB, setExtraPlayerNumB] = useState("");

  // Modal rápido de Gol / Cartão
  const [quickModal, setQuickModal] = useState<QuickModalState | null>(null);
  const [modalMinute, setModalMinute] = useState("");

  const teamsMap = useMemo(() => {
    const map = new Map<string, Team>();
    for (const t of context?.teams || []) {
      if (t?.id) map.set(t.id, t);
    }
    return map;
  }, [context?.teams]);

  // Busca direta de partidas do torneio ativo para garantir isolamento e frescor
  useEffect(() => {
    if (!activeTournamentId) {
      setDirectMatches([]);
      setSelectedMatchId("");
      return;
    }

    let cancelled = false;
    setSelectedMatchId("");
    setOptimisticMatches({});
    optimisticMatchesRef.current = {};

    const fetchActiveMatches = async () => {
      try {
        const { data, error } = await supabase
          .from("matches")
          .select("*")
          .eq("tournament_id", activeTournamentId)
          .order("round", { ascending: true });

        if (error || cancelled || !Array.isArray(data)) return;

        const mapped: Match[] = data.map((row: any, idx: number) => {
          const tAId = row.team_a_id || row.team1_id || "";
          const tBId = row.team_b_id || row.team2_id || "";
          const teamAObj: Team =
            teamsMap.get(tAId) || {
              id: tAId,
              name: "A definir",
              players: [],
              createdAt: "",
            };
          const teamBObj: Team =
            teamsMap.get(tBId) || {
              id: tBId,
              name: "A definir",
              players: [],
              createdAt: "",
            };

          return {
            ...row,
            id: String(row.id),
            tournamentId: row.tournament_id,
            phase: row.phase || (row.group_name ? "GROUP_STAGE" : "KNOCKOUT"),
            status: row.status || "SCHEDULED",
            teamA: teamAObj,
            teamB: teamBObj,
            team_a_id: tAId,
            team_b_id: tBId,
            scoreA: Number(row.score_a ?? 0),
            scoreB: Number(row.score_b ?? 0),
            score_a: Number(row.score_a ?? 0),
            score_b: Number(row.score_b ?? 0),
            penaltiesA: Number(row.penalties_a ?? 0),
            penaltiesB: Number(row.penalties_b ?? 0),
            penalties_a: Number(row.penalties_a ?? 0),
            penalties_b: Number(row.penalties_b ?? 0),
            winnerId: row.winner_id || undefined,
            winner_id: row.winner_id || null,
            tableNumber: Number(row.match_order ?? row.details?.match_number ?? idx + 1),
            detailedScore: row.detailed_score || { rounds: [] },
            details: row.details || {},
          };
        });

        setDirectMatches(mapped);
      } catch (err) {
        console.warn("[FutsalRefereePanel] Falha ao buscar partidas do torneio:", err);
      }
    };

    fetchActiveMatches();
    return () => {
      cancelled = true;
    };
  }, [activeTournamentId, teamsMap]);

  // Mescla partidas do torneio ativo (preferindo directMatches + optimistic overlay)
  const scopedMatches = useMemo(() => {
    const baseSource =
      directMatches.length > 0
        ? directMatches
        : (propMatches || []).filter(
            (m) =>
              !activeTournamentId ||
              !m.tournamentId ||
              m.tournamentId === activeTournamentId ||
              (m as any).tournament_id === activeTournamentId
          );

    const merged = baseSource.map((m) => {
      const opt = optimisticMatches[m.id];
      if (!opt) return m;
      const lastMut = lastMutationTimeRef.current[m.id] || 0;
      const hasPending = Boolean(saveTimersRef.current[m.id] || inFlightSavesRef.current[m.id]);
      if (hasPending || Date.now() - lastMut < 4000) {
        return { ...m, ...opt };
      }
      return opt;
    });

    return sortMatchesForLiveReferee(merged);
  }, [directMatches, propMatches, activeTournamentId, optimisticMatches]);

  // Auto-seleção da primeira partida ativa ou pendente
  useEffect(() => {
    if (scopedMatches.length === 0) {
      if (selectedMatchId) setSelectedMatchId("");
      return;
    }
    const stillExists = scopedMatches.some((m) => m.id === selectedMatchId);
    if (!stillExists) {
      const firstPlayable =
        scopedMatches.find((m) => {
          const s = String(m.status || "").toUpperCase();
          return s === "LIVE" || s === "IN_PROGRESS" || s === "SCHEDULED";
        }) || scopedMatches[0];
      setSelectedMatchId(firstPlayable.id);
    }
  }, [scopedMatches, selectedMatchId]);

  const selectedMatch = useMemo(
    () => scopedMatches.find((m) => m.id === selectedMatchId) || null,
    [scopedMatches, selectedMatchId]
  );

  // Persistência cirúrgica de linha única em `matches`
  const persistSingleMatch = useCallback(async (matchToSave: Match) => {
    const key = matchToSave.id;
    const dbId = getMatchDbId(matchToSave);
    if (!dbId) return;

    if (inFlightSavesRef.current[key]) {
      queuedSaveRef.current[key] = matchToSave;
      return;
    }

    inFlightSavesRef.current[key] = true;
    const versionAtStart = mutationVersionRef.current[key] || 0;
    setSyncStatus("SAVING");

    try {
      const existingDetails =
        matchToSave.details && typeof matchToSave.details === "object"
          ? matchToSave.details
          : {};

      const scoreA = Number(matchToSave.scoreA ?? matchToSave.score_a ?? 0);
      const scoreB = Number(matchToSave.scoreB ?? matchToSave.score_b ?? 0);
      const penA = Number(matchToSave.penaltiesA ?? matchToSave.penalties_a ?? 0);
      const penB = Number(matchToSave.penaltiesB ?? matchToSave.penalties_b ?? 0);

      const payload: Record<string, any> = {
        score_a: scoreA,
        score_b: scoreB,
        penalties_a: penA,
        penalties_b: penB,
        status: matchToSave.status || "LIVE",
        details: existingDetails,
      };

      const { error } = await supabase.from("matches").update(payload).eq("id", dbId);

      if (error) {
        // Fallback seguro sem penalties_a/penalties_b se coluna não existir
        const fallbackPayload: Record<string, any> = {
          score_a: scoreA,
          score_b: scoreB,
          status: matchToSave.status || "LIVE",
          details: existingDetails,
        };
        const { error: fallbackErr } = await supabase
          .from("matches")
          .update(fallbackPayload)
          .eq("id", dbId);
        if (fallbackErr) throw fallbackErr;
      }

      if ((mutationVersionRef.current[key] || 0) === versionAtStart) {
        setSyncStatus("SYNCED");
        setLastFailedMatch(null);
      }

      // Mantém directMatches sincronizado localmente
      setDirectMatches((prev) =>
        prev.map((m) => (m.id === key ? { ...m, ...matchToSave } : m))
      );
    } catch (err) {
      console.error("[FutsalRefereePanel] Erro ao salvar súmula de Futsal:", err);
      setSyncStatus("ERROR");
      setLastFailedMatch(matchToSave);
    } finally {
      inFlightSavesRef.current[key] = false;
      const queued = queuedSaveRef.current[key];
      if (queued) {
        delete queuedSaveRef.current[key];
        void persistSingleMatch(queued);
      }
    }
  }, []);

  const scheduleOptimisticSave = useCallback(
    (updatedMatch: Match, immediate = false) => {
      const key = updatedMatch.id;
      mutationVersionRef.current[key] = (mutationVersionRef.current[key] || 0) + 1;
      lastMutationTimeRef.current[key] = Date.now();

      optimisticMatchesRef.current = {
        ...optimisticMatchesRef.current,
        [key]: updatedMatch,
      };
      setOptimisticMatches((prev) => ({
        ...prev,
        [key]: updatedMatch,
      }));
      setSyncStatus("SAVING");

      if (saveTimersRef.current[key]) {
        clearTimeout(saveTimersRef.current[key]);
        delete saveTimersRef.current[key];
      }

      if (immediate) {
        void persistSingleMatch(updatedMatch);
      } else {
        saveTimersRef.current[key] = setTimeout(() => {
          delete saveTimersRef.current[key];
          const latest = optimisticMatchesRef.current[key] || updatedMatch;
          void persistSingleMatch(latest);
        }, 280);
      }
    },
    [persistSingleMatch]
  );

  const flushMatchSave = useCallback(
    async (matchId: string) => {
      if (!matchId) return;
      if (saveTimersRef.current[matchId]) {
        clearTimeout(saveTimersRef.current[matchId]);
        delete saveTimersRef.current[matchId];
      }
      const latest = optimisticMatchesRef.current[matchId];
      if (latest) {
        await persistSingleMatch(latest);
      }
    },
    [persistSingleMatch]
  );

  // Flush automático ao desmontar
  useEffect(() => {
    const timersRef = saveTimersRef;
    return () => {
      Object.values(timersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const handleSelectMatch = async (nextMatchId: string) => {
    if (selectedMatchId && selectedMatchId !== nextMatchId) {
      await flushMatchSave(selectedMatchId);
    }
    setSelectedMatchId(nextMatchId);
    setQuickModal(null);
  };

  // Carrega elenco inscrito de Team A e Team B a partir de `teams` + `team_members`
  const fetchEnrolledRosterForTeam = useCallback(async (teamId: string): Promise<FutsalPlayer[]> => {
    if (!teamId) return [];
    try {
      const [{ data: teamRow }, { data: memberRows }] = await Promise.all([
        supabase
          .from("teams")
          .select("id, name, player1, player2, manager_name, roster, custom_registration_answers")
          .eq("id", teamId)
          .maybeSingle(),
        supabase
          .from("team_members")
          .select("id, team_id, user_id, email, is_captain")
          .eq("team_id", teamId),
      ]);

      const players: FutsalPlayer[] = [];
      const seenKeys = new Set<string>();

      const pushPlayer = (candidate: {
        id?: string;
        name?: string;
        number?: string | number;
        isCaptain?: boolean;
        userId?: string | null;
        email?: string | null;
      }) => {
        const cleanName = String(candidate.name || "").trim();
        if (!cleanName) return;
        const dedupeKey = (candidate.email || cleanName).trim().toLowerCase();
        if (seenKeys.has(dedupeKey)) return;
        seenKeys.add(dedupeKey);
        players.push({
          id: candidate.id || makeUid("ath"),
          name: cleanName,
          number:
            candidate.number !== undefined && candidate.number !== null
              ? String(candidate.number)
              : "",
          isCaptain: Boolean(candidate.isCaptain),
          isGoalkeeper: false,
          isExtra: false,
          userId: candidate.userId ?? null,
          email: candidate.email ?? null,
        });
      };

      // 1. Prioriza __athlete_members (lista oficial cadastrada na inscrição)
      const answers = (teamRow as any)?.custom_registration_answers;
      const athleteMembers = Array.isArray(answers?.__athlete_members)
        ? answers.__athlete_members
        : [];
      for (const a of athleteMembers) {
        if (a && typeof a === "object") {
          pushPlayer({
            name: a.name || a.full_name,
            number: a.number ?? a.jersey_number ?? "",
            isCaptain: Boolean(a.is_captain || a.role === "CAPTAIN"),
            email: a.email ?? null,
          });
        }
      }

      // 2. Fallback: coluna `roster`
      const rawRoster = (teamRow as any)?.roster;
      if (Array.isArray(rawRoster)) {
        for (const r of rawRoster) {
          if (typeof r === "string") {
            pushPlayer({ name: r });
          } else if (r && typeof r === "object") {
            pushPlayer({
              name: r.name || r.full_name,
              number: r.number ?? r.jersey_number ?? "",
              isCaptain: Boolean(r.is_captain || r.isCaptain),
              email: r.email ?? null,
            });
          }
        }
      }

      // 3. Fallback: `player1`, `player2`, `manager_name`
      if (players.length === 0 && teamRow) {
        if ((teamRow as any).player1) {
          pushPlayer({ name: (teamRow as any).player1, isCaptain: true });
        }
        if ((teamRow as any).player2) {
          pushPlayer({ name: (teamRow as any).player2 });
        }
        if (players.length === 0 && (teamRow as any).manager_name) {
          pushPlayer({ name: (teamRow as any).manager_name, isCaptain: true });
        }
      }

      // 4. Complementa com `team_members` (enriquecendo via profiles se tiver user_id)
      if (Array.isArray(memberRows) && memberRows.length > 0) {
        const userIds = memberRows
          .map((m: any) => m.user_id)
          .filter((id: any): id is string => Boolean(id));
        const profileNames = new Map<string, string>();
        if (userIds.length > 0) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", userIds);
          for (const p of profiles || []) {
            if (p?.id && p?.full_name) profileNames.set(p.id, p.full_name);
          }
        }

        for (const m of memberRows as any[]) {
          const emailLower = String(m.email || "").trim().toLowerCase();
          const existing = players.find(
            (p) => emailLower && p.email && p.email.trim().toLowerCase() === emailLower
          );
          if (existing) {
            existing.userId = existing.userId || m.user_id || null;
            if (m.is_captain) existing.isCaptain = true;
          } else {
            const fallbackName =
              (m.user_id && profileNames.get(m.user_id)) ||
              (m.email ? String(m.email).split("@")[0] : "");
            if (fallbackName) {
              pushPlayer({
                id: m.id,
                name: fallbackName,
                isCaptain: Boolean(m.is_captain),
                userId: m.user_id ?? null,
                email: m.email ?? null,
              });
            }
          }
        }
      }

      return players;
    } catch (err) {
      console.warn("[FutsalRefereePanel] Erro ao carregar elenco inscrito:", err);
      return [];
    }
  }, []);

  // Dados de Futsal da partida atualmente selecionada
  const futsalData: FutsalMatchData = useMemo(() => {
    if (!selectedMatch) return createEmptyFutsalData(tournament?.location || "");
    return extractFutsalData(selectedMatch, tournament?.location || "");
  }, [selectedMatch, tournament?.location]);

  const rules = useMemo(
    () =>
      resolveFutsalRules(
        tournament,
        selectedMatch?.phase || null,
        selectedMatch?.group_name || null
      ),
    [tournament, selectedMatch?.phase, selectedMatch?.group_name]
  );

  // Helper central para mutar `details.futsal` (e opcionalmente scoreA/scoreB/penalties/status) com Optimistic UI
  const mutateFutsalMatch = useCallback(
    (
      updater: (
        prevData: FutsalMatchData,
        prevMatch: Match
      ) => {
        futsal: FutsalMatchData;
        scoreA?: number;
        scoreB?: number;
        penaltiesA?: number;
        penaltiesB?: number;
        status?: string;
      },
      options?: { immediate?: boolean }
    ) => {
      if (!selectedMatch || isReadOnly) return;

      const currentLatest = optimisticMatchesRef.current[selectedMatch.id] || selectedMatch;
      const currentData = extractFutsalData(currentLatest, tournament?.location || "");
      const result = updater(currentData, currentLatest);

      const nextScoreA =
        result.scoreA !== undefined
          ? result.scoreA
          : Number(currentLatest.scoreA ?? currentLatest.score_a ?? 0);
      const nextScoreB =
        result.scoreB !== undefined
          ? result.scoreB
          : Number(currentLatest.scoreB ?? currentLatest.score_b ?? 0);
      const nextPenA =
        result.penaltiesA !== undefined
          ? result.penaltiesA
          : Number(currentLatest.penaltiesA ?? currentLatest.penalties_a ?? 0);
      const nextPenB =
        result.penaltiesB !== undefined
          ? result.penaltiesB
          : Number(currentLatest.penaltiesB ?? currentLatest.penalties_b ?? 0);
      const nextStatus =
        result.status ||
        (String(currentLatest.status || "").toUpperCase() === "SCHEDULED"
          ? "LIVE"
          : currentLatest.status || "LIVE");

      const existingDetails =
        currentLatest.details && typeof currentLatest.details === "object"
          ? currentLatest.details
          : {};

      const nextMatch: Match = {
        ...currentLatest,
        status: nextStatus,
        scoreA: nextScoreA,
        scoreB: nextScoreB,
        score_a: nextScoreA,
        score_b: nextScoreB,
        penaltiesA: nextPenA,
        penaltiesB: nextPenB,
        penalties_a: nextPenA,
        penalties_b: nextPenB,
        details: {
          ...existingDetails,
          futsal: {
            ...result.futsal,
            updatedAt: new Date().toISOString(),
          },
        },
      };

      scheduleOptimisticSave(nextMatch, Boolean(options?.immediate));
    },
    [selectedMatch, isReadOnly, tournament?.location, scheduleOptimisticSave]
  );

  // Carregamento automático do elenco quando a partida ainda não possui rosters em `details.futsal`
  useEffect(() => {
    if (!selectedMatch || isReadOnly) return;
    const matchKey = selectedMatch.id;
    const existing = extractFutsalData(selectedMatch, tournament?.location || "");
    const teamAId = getTeamId(selectedMatch, "A");
    const teamBId = getTeamId(selectedMatch, "B");

    const needsA = Boolean(teamAId) && existing.rosters.A.length === 0;
    const needsB = Boolean(teamBId) && existing.rosters.B.length === 0;

    if ((!needsA && !needsB) || autoLoadedRostersRef.current[matchKey]) return;
    autoLoadedRostersRef.current[matchKey] = true;

    let cancelled = false;
    setLoadingRosterForMatch(matchKey);

    const loadBoth = async () => {
      try {
        const [rosterA, rosterB] = await Promise.all([
          needsA ? fetchEnrolledRosterForTeam(teamAId) : Promise.resolve(existing.rosters.A),
          needsB ? fetchEnrolledRosterForTeam(teamBId) : Promise.resolve(existing.rosters.B),
        ]);
        if (cancelled) return;
        if (rosterA.length === 0 && rosterB.length === 0) return;

        mutateFutsalMatch((prev) => ({
          futsal: {
            ...prev,
            rosters: {
              A: prev.rosters.A.length > 0 ? prev.rosters.A : rosterA,
              B: prev.rosters.B.length > 0 ? prev.rosters.B : rosterB,
            },
          },
          status: selectedMatch.status || "SCHEDULED",
        }));
      } finally {
        if (!cancelled) setLoadingRosterForMatch(null);
      }
    };

    void loadBoth();
    return () => {
      cancelled = true;
    };
  }, [selectedMatch, isReadOnly, tournament?.location, fetchEnrolledRosterForTeam, mutateFutsalMatch]);

  const handleReloadEnrolledRosters = async () => {
    if (!selectedMatch || isReadOnly) return;
    const teamAId = getTeamId(selectedMatch, "A");
    const teamBId = getTeamId(selectedMatch, "B");
    setLoadingRosterForMatch(selectedMatch.id);
    try {
      const [freshA, freshB] = await Promise.all([
        fetchEnrolledRosterForTeam(teamAId),
        fetchEnrolledRosterForTeam(teamBId),
      ]);
      mutateFutsalMatch((prev) => {
        const mergeSide = (existingList: FutsalPlayer[], incoming: FutsalPlayer[]) => {
          const merged = [...existingList];
          for (const inc of incoming) {
            const exists = merged.some(
              (p) =>
                (inc.email && p.email && p.email.toLowerCase() === inc.email.toLowerCase()) ||
                p.name.trim().toLowerCase() === inc.name.trim().toLowerCase()
            );
            if (!exists) merged.push(inc);
          }
          return merged;
        };
        return {
          futsal: {
            ...prev,
            rosters: {
              A: mergeSide(prev.rosters.A, freshA),
              B: mergeSide(prev.rosters.B, freshB),
            },
          },
          status: selectedMatch.status,
        };
      });
    } finally {
      setLoadingRosterForMatch(null);
    }
  };

  // Ações de Elenco
  const handleUpdatePlayer = (
    side: FutsalTeamSide,
    playerId: string,
    patch: Partial<FutsalPlayer>
  ) => {
    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        rosters: {
          ...prev.rosters,
          [side]: prev.rosters[side].map((p) => {
            if (p.id !== playerId) {
              // Apenas 1 capitão por equipe se o usuário ativar capitão
              if (patch.isCaptain === true && p.isCaptain) {
                return { ...p, isCaptain: false };
              }
              return p;
            }
            return { ...p, ...patch };
          }),
        },
      },
      status: m.status,
    }));
  };

  const handleAddExtraPlayer = (side: FutsalTeamSide) => {
    const rawName = (side === "A" ? extraPlayerNameA : extraPlayerNameB).trim();
    const rawNum = (side === "A" ? extraPlayerNumA : extraPlayerNumB).trim();
    if (!rawName) return;

    const cleanNum = rawNum.replace(/\D/g, "").slice(0, 2);
    const newPlayer: FutsalPlayer = {
      id: makeUid("extra"),
      name: rawName,
      number: cleanNum,
      isCaptain: false,
      isGoalkeeper: false,
      isExtra: true,
    };

    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        rosters: {
          ...prev.rosters,
          [side]: [...prev.rosters[side], newPlayer],
        },
      },
      status: m.status,
    }));

    if (side === "A") {
      setExtraPlayerNameA("");
      setExtraPlayerNumA("");
    } else {
      setExtraPlayerNameB("");
      setExtraPlayerNumB("");
    }
  };

  const handleRemoveExtraPlayer = (side: FutsalTeamSide, playerId: string) => {
    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        rosters: {
          ...prev.rosters,
          [side]: prev.rosters[side].filter((p) => p.id !== playerId),
        },
      },
      status: m.status,
    }));
  };

  // Ações de Arbitragem / Dados Oficiais
  const handleUpdateOfficial = (field: keyof FutsalMatchData["officials"], value: string) => {
    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        officials: {
          ...prev.officials,
          [field]: value,
        },
      },
      status: m.status,
    }));
  };

  // Trocar período ativo
  const handleSetPeriod = (period: FutsalPeriod) => {
    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        currentPeriod: period,
      },
      status: m.status === "SCHEDULED" ? "LIVE" : m.status,
    }));
  };

  // Registrar Gol (com artilheiro, sem autor ou gol contra)
  const handleConfirmGoal = (options: {
    scoringTeam: FutsalTeamSide;
    player?: FutsalPlayer | null;
    isOwnGoal?: boolean;
    minute?: string;
  }) => {
    mutateFutsalMatch((prev) => {
      const newEvent: FutsalEvent = {
        id: makeUid("gol"),
        type: options.isOwnGoal ? "OWN_GOAL" : "GOAL",
        team: options.scoringTeam,
        authorTeam: options.isOwnGoal
          ? options.scoringTeam === "A"
            ? "B"
            : "A"
          : options.scoringTeam,
        period: prev.currentPeriod === "PEN" ? "2T" : prev.currentPeriod,
        minute: (options.minute || "").trim(),
        playerId: options.player?.id ?? null,
        playerName: options.isOwnGoal
          ? "Gol Contra"
          : options.player?.name ?? "Gol sem autor especificado",
        playerNumber: options.player?.number || null,
        createdAt: new Date().toISOString(),
      };
      const nextEvents = [...prev.events, newEvent];
      const { scoreA, scoreB } = recalculateFutsalGoals(nextEvents);
      return {
        futsal: { ...prev, events: nextEvents },
        scoreA,
        scoreB,
        status: "LIVE",
      };
    });
    setQuickModal(null);
    setModalMinute("");
  };

  // Registrar Cartão (Amarelo / Vermelho com regra automática de 2º Amarelo -> Vermelho)
  const handleConfirmCard = (options: {
    team: FutsalTeamSide;
    cardType: "YELLOW_CARD" | "RED_CARD";
    player?: FutsalPlayer | null;
    minute?: string;
  }) => {
    mutateFutsalMatch((prev) => {
      let resolvedType: FutsalEvent["type"] = options.cardType;
      if (options.cardType === "YELLOW_CARD" && options.player) {
        const currentDiscipline = computeFutsalPlayerDiscipline(
          prev.events,
          options.team,
          options.player.id,
          options.player.name
        );
        if (currentDiscipline.yellows >= 1) {
          resolvedType = "SECOND_YELLOW_RED";
        }
      }

      const newEvent: FutsalEvent = {
        id: makeUid("card"),
        type: resolvedType,
        team: options.team,
        period: prev.currentPeriod,
        minute: (options.minute || "").trim(),
        playerId: options.player?.id ?? null,
        playerName: options.player?.name ?? "Atleta não identificado",
        playerNumber: options.player?.number || null,
        createdAt: new Date().toISOString(),
      };

      return {
        futsal: {
          ...prev,
          events: [...prev.events, newEvent],
        },
        status: "LIVE",
      };
    });
    setQuickModal(null);
    setModalMinute("");
  };

  // Remover evento da linha do tempo (recalcula placar se for gol)
  const handleDeleteEvent = (eventId: string) => {
    mutateFutsalMatch((prev, m) => {
      const target = prev.events.find((e) => e.id === eventId);
      const nextEvents = prev.events.filter((e) => e.id !== eventId);
      const isGoal = target && (target.type === "GOAL" || target.type === "OWN_GOAL");
      const recalc = isGoal ? recalculateFutsalGoals(nextEvents) : null;

      return {
        futsal: {
          ...prev,
          events: nextEvents,
        },
        scoreA: recalc ? recalc.scoreA : Number(m.scoreA ?? m.score_a ?? 0),
        scoreB: recalc ? recalc.scoreB : Number(m.scoreB ?? m.score_b ?? 0),
      };
    });
  };

  // Faltas acumulativas por período
  const handleAdjustFoul = (side: FutsalTeamSide, periodKey: "p1" | "p2", delta: number) => {
    mutateFutsalMatch((prev) => {
      const currentVal = prev.fouls[side][periodKey] || 0;
      const nextVal = Math.max(0, currentVal + delta);
      return {
        futsal: {
          ...prev,
          fouls: {
            ...prev.fouls,
            [side]: {
              ...prev.fouls[side],
              [periodKey]: nextVal,
            },
          },
        },
        status: "LIVE",
      };
    });
  };

  // Pedidos de Tempo (Timeouts) por período
  const handleToggleTimeout = (side: FutsalTeamSide, periodKey: "p1" | "p2") => {
    mutateFutsalMatch((prev) => {
      const wasUsed = prev.timeouts[side][periodKey].used;
      const periodEnum: FutsalPeriod = periodKey === "p1" ? "1T" : "2T";
      let nextEvents = [...prev.events];

      if (!wasUsed) {
        nextEvents.push({
          id: makeUid("to"),
          type: "TIMEOUT",
          team: side,
          period: periodEnum,
          minute: prev.timeouts[side][periodKey].minute || "",
          createdAt: new Date().toISOString(),
        });
      } else {
        // Remove o último registro de timeout daquele time/período
        const revIdx = [...nextEvents]
          .reverse()
          .findIndex(
            (e) => e.type === "TIMEOUT" && e.team === side && e.period === periodEnum
          );
        if (revIdx !== -1) {
          const removeIdx = nextEvents.length - 1 - revIdx;
          nextEvents.splice(removeIdx, 1);
        }
      }

      return {
        futsal: {
          ...prev,
          events: nextEvents,
          timeouts: {
            ...prev.timeouts,
            [side]: {
              ...prev.timeouts[side],
              [periodKey]: {
                ...prev.timeouts[side][periodKey],
                used: !wasUsed,
              },
            },
          },
        },
        status: "LIVE",
      };
    });
  };

  const handleTimeoutMinuteChange = (
    side: FutsalTeamSide,
    periodKey: "p1" | "p2",
    minute: string
  ) => {
    mutateFutsalMatch((prev, m) => ({
      futsal: {
        ...prev,
        timeouts: {
          ...prev.timeouts,
          [side]: {
            ...prev.timeouts[side],
            [periodKey]: {
              ...prev.timeouts[side][periodKey],
              minute,
            },
          },
        },
      },
      status: m.status,
    }));
  };

  // Pênaltis (Mata-Mata empatado)
  const handleAdjustPenalties = (side: FutsalTeamSide, delta: number) => {
    mutateFutsalMatch((prev, m) => {
      const curA = Number(m.penaltiesA ?? m.penalties_a ?? 0);
      const curB = Number(m.penaltiesB ?? m.penalties_b ?? 0);
      return {
        futsal: prev,
        penaltiesA: side === "A" ? Math.max(0, curA + delta) : curA,
        penaltiesB: side === "B" ? Math.max(0, curB + delta) : curB,
        status: "LIVE",
      };
    });
  };

  // Iniciar partida
  const handleStartCurrentMatch = () => {
    if (!selectedMatch || isReadOnly) return;
    mutateFutsalMatch((prev) => ({ futsal: prev, status: "LIVE" }), { immediate: true });
    onStartMatch?.(selectedMatch.id);
  };

  // Finalizar partida e oficializar resultado (fluxo cirúrgico)
  const handleCompleteMatch = async () => {
    if (!selectedMatch || isReadOnly || isFinishing) return;

    const latest = optimisticMatchesRef.current[selectedMatch.id] || selectedMatch;
    const scoreA = Number(latest.scoreA ?? latest.score_a ?? 0);
    const scoreB = Number(latest.scoreB ?? latest.score_b ?? 0);
    const penA = Number(latest.penaltiesA ?? latest.penalties_a ?? 0);
    const penB = Number(latest.penaltiesB ?? latest.penalties_b ?? 0);
    const teamAId = getTeamId(latest, "A");
    const teamBId = getTeamId(latest, "B");

    let winnerId = "";
    if (scoreA > scoreB) {
      winnerId = teamAId;
    } else if (scoreB > scoreA) {
      winnerId = teamBId;
    } else if (rules.isKnockoutPhase) {
      if (penA > penB) winnerId = teamAId;
      else if (penB > penA) winnerId = teamBId;
      else {
        alert(
          "Em partidas eliminatórias (mata-mata), o empate precisa ser decidido nos pênaltis antes de encerrar a partida."
        );
        return;
      }
    }

    const teamAName = getTeamName(latest, "A", teamsMap);
    const teamBName = getTeamName(latest, "B", teamsMap);
    const confirmMsg =
      scoreA === scoreB && !rules.isKnockoutPhase
        ? `Confirmar empate final em ${teamAName} ${scoreA} x ${scoreB} ${teamBName}?`
        : scoreA === scoreB
        ? `Confirmar resultado final: ${teamAName} ${scoreA} (${penA}) x (${penB}) ${scoreB} ${teamBName}?`
        : `Confirmar resultado final: ${teamAName} ${scoreA} x ${scoreB} ${teamBName}?`;

    if (!window.confirm(confirmMsg)) return;

    setIsFinishing(true);
    try {
      // 1. Garante flush completo de `details.futsal` antes de oficializar
      await flushMatchSave(latest.id);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      const res = await completeMatchAction({
        matchId: getMatchDbId(latest),
        scoreA,
        scoreB,
        setsA: 0,
        setsB: 0,
        penaltiesA: penA,
        penaltiesB: penB,
        winnerId: winnerId || undefined,
        sportType: "FUTSAL",
        userAuthToken: session?.access_token,
      });

      if (!res?.success) {
        alert(`Erro ao oficializar partida de Futsal: ${res?.error || "Erro desconhecido."}`);
        return;
      }

      const completedMatch: Match = {
        ...latest,
        status: "COMPLETED",
        scoreA,
        scoreB,
        score_a: scoreA,
        score_b: scoreB,
        penaltiesA: penA,
        penaltiesB: penB,
        penalties_a: penA,
        penalties_b: penB,
        winnerId: winnerId || undefined,
        winner_id: winnerId || null,
      };

      optimisticMatchesRef.current = {
        ...optimisticMatchesRef.current,
        [latest.id]: completedMatch,
      };
      setOptimisticMatches((prev) => ({ ...prev, [latest.id]: completedMatch }));
      setDirectMatches((prev) =>
        prev.map((m) => (m.id === latest.id ? completedMatch : m))
      );

      if (context?.handleUpdateMatch) {
        context.handleUpdateMatch(completedMatch);
      }
      // Recarrega partidas do torneio para refletir eventual avanço automático no mata-mata
      if (activeTournamentId) {
        const { data: refreshed } = await supabase
          .from("matches")
          .select("*")
          .eq("tournament_id", activeTournamentId)
          .order("round", { ascending: true });
        if (Array.isArray(refreshed)) {
          setDirectMatches((prev) =>
            refreshed.map((row: any, idx: number) => {
              const prevMatch = prev.find((p) => p.id === String(row.id));
              const tAId = row.team_a_id || row.team1_id || "";
              const tBId = row.team_b_id || row.team2_id || "";
              const teamAObj: Team =
                teamsMap.get(tAId) ||
                prevMatch?.teamA || { id: tAId, name: "A definir", players: [], createdAt: "" };
              const teamBObj: Team =
                teamsMap.get(tBId) ||
                prevMatch?.teamB || { id: tBId, name: "A definir", players: [], createdAt: "" };
              return {
                ...row,
                id: String(row.id),
                tournamentId: row.tournament_id,
                phase: row.phase || (row.group_name ? "GROUP_STAGE" : "KNOCKOUT"),
                status: row.status || "SCHEDULED",
                teamA: teamAObj,
                teamB: teamBObj,
                team_a_id: tAId,
                team_b_id: tBId,
                scoreA: Number(row.score_a ?? 0),
                scoreB: Number(row.score_b ?? 0),
                score_a: Number(row.score_a ?? 0),
                score_b: Number(row.score_b ?? 0),
                penaltiesA: Number(row.penalties_a ?? 0),
                penaltiesB: Number(row.penalties_b ?? 0),
                penalties_a: Number(row.penalties_a ?? 0),
                penalties_b: Number(row.penalties_b ?? 0),
                winnerId: row.winner_id || undefined,
                winner_id: row.winner_id || null,
                tableNumber: Number(row.match_order ?? row.details?.match_number ?? idx + 1),
                detailedScore: row.detailed_score || { rounds: [] },
                details: row.details || {},
              };
            })
          );
        }
      }
    } catch (err: any) {
      console.error("[FutsalRefereePanel] Erro ao encerrar partida:", err);
      alert(`Falha ao encerrar partida: ${err?.message || "Tente novamente."}`);
    } finally {
      setIsFinishing(false);
    }
  };

  // Zerar súmula (reset completo da partida)
  const handleResetCurrentMatch = async () => {
    if (!selectedMatch || isReadOnly || isResetting) return;
    if (
      !window.confirm(
        "Deseja zerar o placar, faltas, cartões, pedidos de tempo e eventos desta partida de Futsal? (Os elencos e numerações serão mantidos.)"
      )
    ) {
      return;
    }

    setIsResetting(true);
    try {
      const preservedRosters = futsalData.rosters;
      const preservedOfficials = futsalData.officials;
      const cleanFutsal: FutsalMatchData = {
        ...createEmptyFutsalData(tournament?.location || ""),
        rosters: preservedRosters,
        officials: preservedOfficials,
      };

      const {
        data: { session },
      } = await supabase.auth.getSession();

      await resetMatchAction({
        matchId: getMatchDbId(selectedMatch),
        userAuthToken: session?.access_token,
      });

      const existingDetails =
        selectedMatch.details && typeof selectedMatch.details === "object"
          ? selectedMatch.details
          : {};

      const resetMatch: Match = {
        ...selectedMatch,
        status: "SCHEDULED",
        scoreA: 0,
        scoreB: 0,
        score_a: 0,
        score_b: 0,
        penaltiesA: 0,
        penaltiesB: 0,
        penalties_a: 0,
        penalties_b: 0,
        winnerId: undefined,
        winner_id: null,
        details: {
          ...existingDetails,
          futsal: cleanFutsal,
        },
      };

      scheduleOptimisticSave(resetMatch, true);
      if (onResetMatch) await onResetMatch(selectedMatch.id);
    } catch (err: any) {
      console.error("[FutsalRefereePanel] Erro ao zerar partida:", err);
      alert(`Erro ao zerar partida: ${err?.message || "Tente novamente."}`);
    } finally {
      setIsResetting(false);
    }
  };

  const teamAName = selectedMatch ? getTeamName(selectedMatch, "A", teamsMap) : "Equipe A";
  const teamBName = selectedMatch ? getTeamName(selectedMatch, "B", teamsMap) : "Equipe B";
  const scoreA = Number(selectedMatch?.scoreA ?? selectedMatch?.score_a ?? 0);
  const scoreB = Number(selectedMatch?.scoreB ?? selectedMatch?.score_b ?? 0);
  const penaltiesA = Number(selectedMatch?.penaltiesA ?? selectedMatch?.penalties_a ?? 0);
  const penaltiesB = Number(selectedMatch?.penaltiesB ?? selectedMatch?.penalties_b ?? 0);
  const isCompleted =
    String(selectedMatch?.status || "").toUpperCase() === "COMPLETED";
  const isScheduled =
    String(selectedMatch?.status || "").toUpperCase() === "SCHEDULED";

  const availablePeriods: FutsalPeriod[] = useMemo(() => {
    const list: FutsalPeriod[] = ["1T", "2T"];
    if (rules.isKnockoutPhase && rules.hasExtraTime) {
      list.push("ET1", "ET2");
    }
    if (rules.isKnockoutPhase && rules.hasPenalties) {
      list.push("PEN");
    }
    return list;
  }, [rules.isKnockoutPhase, rules.hasExtraTime, rules.hasPenalties]);

  const showPenaltiesBox =
    rules.isKnockoutPhase &&
    rules.hasPenalties &&
    (futsalData.currentPeriod === "PEN" ||
      penaltiesA > 0 ||
      penaltiesB > 0 ||
      (scoreA === scoreB && !isScheduled));

  const renderFoulCard = (side: FutsalTeamSide, name: string) => {
    const teamFouls = futsalData.fouls[side];
    const limit = rules.foulLimit;
    const slots = Array.from({ length: limit }, (_, idx) => idx + 1);

    const renderPeriodRow = (label: string, periodKey: "p1" | "p2", count: number) => {
      const limitReached = count >= limit;
      return (
        <div
          className={`p-3 rounded-xl border transition-all ${
            limitReached
              ? "bg-red-50 dark:bg-red-500/10 border-red-500/40"
              : "bg-zinc-50 dark:bg-zinc-900/60 border-zinc-200 dark:border-zinc-800"
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
              {label}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isReadOnly || isCompleted || count <= 0}
                onClick={() => handleAdjustFoul(side, periodKey, -1)}
                className="w-7 h-7 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-30 text-zinc-800 dark:text-zinc-200 font-black text-sm flex items-center justify-center cursor-pointer"
                title="Remover falta"
              >
                -
              </button>
              <span className="w-7 text-center font-mono text-sm font-black text-zinc-900 dark:text-white">
                {count}
              </span>
              <button
                type="button"
                disabled={isReadOnly || isCompleted}
                onClick={() => handleAdjustFoul(side, periodKey, 1)}
                className="w-7 h-7 rounded-lg bg-amber-100 dark:bg-amber-500/20 hover:bg-amber-200 dark:hover:bg-amber-500/30 border border-amber-500/40 disabled:opacity-30 text-amber-800 dark:text-amber-300 font-black text-sm flex items-center justify-center cursor-pointer"
                title="Adicionar falta"
              >
                +
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {slots.map((n) => {
              const active = count >= n;
              const isFinalLimit = n === limit;
              return (
                <span
                  key={`${side}-${periodKey}-${n}`}
                  className={`w-7 h-7 rounded-lg border text-xs font-mono font-black flex items-center justify-center transition-all ${
                    active
                      ? isFinalLimit
                        ? "bg-red-500 border-red-400 text-white shadow-sm shadow-red-500/40"
                        : "bg-amber-500 border-amber-400 text-zinc-950"
                      : "bg-zinc-100 dark:bg-zinc-950/60 border-zinc-200 dark:border-zinc-800 text-zinc-500"
                  }`}
                >
                  {n}
                </span>
              );
            })}
            {count > limit && (
              <span className="px-2 h-7 rounded-lg bg-red-600 text-white font-mono text-xs font-black flex items-center">
                +{count - limit}
              </span>
            )}
          </div>

          {limitReached && (
            <div className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 bg-red-50 dark:bg-red-500/15 border border-red-500/30 rounded-lg px-2.5 py-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
              <span>Limite atingido — Próxima falta: Tiro Livre Direto (10m)</span>
            </div>
          )}
        </div>
      );
    };

    return (
      <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-200 truncate">
            Faltas • {name}
          </h4>
          <span className="text-[10px] font-bold text-zinc-500 uppercase">
            Limite: {limit}
          </span>
        </div>
        {renderPeriodRow("1º Período", "p1", teamFouls.p1)}
        {renderPeriodRow("2º Período", "p2", teamFouls.p2)}
      </div>
    );
  };

  const renderRosterEditor = (side: FutsalTeamSide, name: string) => {
    const roster = futsalData.rosters[side];
    const extraName = side === "A" ? extraPlayerNameA : extraPlayerNameB;
    const extraNum = side === "A" ? extraPlayerNumA : extraPlayerNumB;

    return (
      <div className="bg-zinc-50 dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                side === "A"
                  ? "bg-sky-100 dark:bg-[#00a2ff]/20 text-brand-electric dark:text-[#00a2ff] border border-[#00a2ff]/30"
                  : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/30"
              }`}
            >
              Equipe {side}
            </span>
            <span className="text-xs font-bold text-zinc-900 dark:text-white truncate">{name}</span>
          </div>
          <span className="text-[10px] font-semibold text-zinc-500">
            {roster.length} {roster.length === 1 ? "atleta" : "atletas"}
          </span>
        </div>

        {roster.length === 0 ? (
          <p className="text-[11px] text-zinc-500 italic py-2">
            Nenhum atleta carregado. Adicione jogadores avulsos abaixo ou recarregue os inscritos.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {roster.map((player) => {
              const disc = computeFutsalPlayerDiscipline(
                futsalData.events,
                side,
                player.id,
                player.name
              );
              return (
                <div
                  key={player.id}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs ${
                    disc.isExpelled
                      ? "bg-red-50 dark:bg-red-500/10 border-red-500/40"
                      : "bg-white dark:bg-zinc-950/70 border-zinc-200 dark:border-zinc-800"
                  }`}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={2}
                    placeholder="Nº"
                    disabled={isReadOnly}
                    value={player.number}
                    onChange={(e) =>
                      handleUpdatePlayer(side, player.id, {
                        number: e.target.value.replace(/\D/g, "").slice(0, 2),
                      })
                    }
                    className="w-11 px-1.5 py-1 rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-center font-mono text-xs font-black text-zinc-900 dark:text-white focus:border-[#00a2ff] focus:outline-none"
                    title="Número da camisa (0 a 99)"
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-semibold truncate ${
                          disc.isExpelled ? "line-through text-red-700 dark:text-red-300" : "text-zinc-800 dark:text-zinc-200"
                        }`}
                      >
                        {player.name}
                      </span>
                      {disc.yellows > 0 && (
                        <span
                          className="inline-flex items-center px-1 py-0.5 rounded bg-yellow-400 text-zinc-950 text-[9px] font-black"
                          title="Cartão Amarelo"
                        >
                          {disc.yellows}A
                        </span>
                      )}
                      {disc.isExpelled && (
                        <span
                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase"
                          title={
                            disc.hasSecondYellow
                              ? "Expulso (2º Amarelo → Vermelho)"
                              : "Expulso (Cartão Vermelho)"
                          }
                        >
                          EXPULSO
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() =>
                      handleUpdatePlayer(side, player.id, { isCaptain: !player.isCaptain })
                    }
                    className={`w-6 h-6 rounded text-[10px] font-black border transition-all cursor-pointer ${
                      player.isCaptain
                        ? "bg-amber-500 text-zinc-950 border-amber-400"
                        : "bg-white dark:bg-zinc-900 text-zinc-500 border-zinc-300 dark:border-zinc-700 hover:text-zinc-900 dark:hover:text-zinc-200"
                    }`}
                    title="Marcar como Capitão (C)"
                  >
                    C
                  </button>

                  <button
                    type="button"
                    disabled={isReadOnly}
                    onClick={() =>
                      handleUpdatePlayer(side, player.id, { isGoalkeeper: !player.isGoalkeeper })
                    }
                    className={`w-6 h-6 rounded text-[10px] font-black border transition-all cursor-pointer ${
                      player.isGoalkeeper
                        ? "bg-emerald-500 text-zinc-950 border-emerald-400"
                        : "bg-white dark:bg-zinc-900 text-zinc-500 border-zinc-300 dark:border-zinc-700 hover:text-zinc-900 dark:hover:text-zinc-200"
                    }`}
                    title="Marcar como Goleiro (G)"
                  >
                    G
                  </button>

                  {player.isExtra && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => handleRemoveExtraPlayer(side, player.id)}
                      className="p-1 text-zinc-500 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                      title="Remover atleta avulso"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Adicionar atleta avulso no dia do jogo */}
        {!isReadOnly && (
          <div className="flex items-center gap-1.5 pt-1 border-t border-zinc-200/80 dark:border-zinc-800/80">
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              placeholder="Nº"
              value={extraNum}
              onChange={(e) =>
                side === "A"
                  ? setExtraPlayerNumA(e.target.value.replace(/\D/g, "").slice(0, 2))
                  : setExtraPlayerNumB(e.target.value.replace(/\D/g, "").slice(0, 2))
              }
              className="w-11 px-1.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-center font-mono text-xs text-zinc-900 dark:text-white focus:border-[#00a2ff] focus:outline-none"
            />
            <input
              type="text"
              placeholder="Adicionar atleta avulso..."
              value={extraName}
              onChange={(e) =>
                side === "A"
                  ? setExtraPlayerNameA(e.target.value)
                  : setExtraPlayerNameB(e.target.value)
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddExtraPlayer(side);
                }
              }}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder-zinc-500 focus:border-[#00a2ff] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleAddExtraPlayer(side)}
              disabled={!extraName.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-40 text-zinc-800 dark:text-zinc-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className="print:hidden grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Coluna Esquerda: Lista de Confrontos do Torneio */}
        <aside className="lg:col-span-4 xl:col-span-3 bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-col max-h-[820px]">
          <div className="flex items-center justify-between pb-3 mb-3 border-b border-zinc-200 dark:border-zinc-800">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-zinc-900 dark:text-white flex items-center gap-1.5">
                <Activity className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Confrontos do Torneio
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                ⚽ Futsal • {scopedMatches.length}{" "}
                {scopedMatches.length === 1 ? "jogo" : "jogos"}
              </p>
            </div>
          </div>

          {scopedMatches.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
              <Shield className="w-8 h-8 text-zinc-700 mb-2" />
              <p className="text-xs font-bold text-zinc-600 dark:text-zinc-400">
                Nenhuma partida gerada ainda
              </p>
              <p className="text-[11px] text-zinc-600 mt-1">
                Gere o chaveamento ou os grupos para abrir a súmula digital de Futsal.
              </p>
            </div>
          ) : (
            <div className="space-y-2 overflow-y-auto pr-1 flex-1">
              {scopedMatches.map((m) => {
                const isSel = m.id === selectedMatchId;
                const statusUpper = String(m.status || "").toUpperCase();
                const isDone = statusUpper === "COMPLETED";
                const isLive = statusUpper === "LIVE" || statusUpper === "IN_PROGRESS";
                const mTeamA = getTeamName(m, "A", teamsMap);
                const mTeamB = getTeamName(m, "B", teamsMap);
                const mScoreA = Number(m.scoreA ?? m.score_a ?? 0);
                const mScoreB = Number(m.scoreB ?? m.score_b ?? 0);
                const phaseTag = m.group_name
                  ? m.group_name
                  : formatPhaseName(m.phase || "Eliminatória");

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void handleSelectMatch(m.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      isSel
                        ? "bg-emerald-50 dark:bg-emerald-500/10 border-emerald-500/50 shadow-sm"
                        : "bg-zinc-50 dark:bg-zinc-900/50 border-zinc-200/90 dark:border-zinc-800/90 hover:border-zinc-300 dark:hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 truncate">
                        {phaseTag}
                      </span>
                      {isLive ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[9px] font-black uppercase">
                          AO VIVO
                        </span>
                      ) : isDone ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 text-[9px] font-black uppercase">
                          FIM
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 text-[9px] font-bold uppercase">
                          AGUARD.
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate">{mTeamA}</span>
                        <span className="font-mono font-black text-zinc-900 dark:text-white">{mScoreA}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate">{mTeamB}</span>
                        <span className="font-mono font-black text-zinc-900 dark:text-white">{mScoreB}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        {/* Coluna Direita: Súmula Digital Completa de Futsal */}
        <section className="lg:col-span-8 xl:col-span-9 space-y-4">
          {!selectedMatch ? (
            <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-12 text-center">
              <Trophy className="w-10 h-10 text-zinc-700 mx-auto mb-3" />
              <h3 className="text-sm font-black text-zinc-700 dark:text-zinc-300 uppercase">
                Selecione uma partida de Futsal
              </h3>
              <p className="text-xs text-zinc-500 mt-1">
                Escolha um confronto na barra lateral para abrir a súmula digital e de impressão.
              </p>
            </div>
          ) : (
            <>
              {/* Cabeçalho + Badge de Regras Dinâmicas + Ações */}
              <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                        ⚽ Súmula Digital • Futsal
                      </span>
                      <span className="text-xs font-bold text-zinc-600 dark:text-zinc-400">
                        {selectedMatch.group_name
                          ? `Fase de Grupos • ${selectedMatch.group_name}`
                          : formatPhaseName(selectedMatch.phase || "Eliminatória")}
                      </span>
                      {/* Indicador discreto de sincronização */}
                      {syncStatus === "SAVING" && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                          Salvando...
                        </span>
                      )}
                      {syncStatus === "SYNCED" && (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sincronizado
                        </span>
                      )}
                      {syncStatus === "ERROR" && (
                        <button
                          type="button"
                          onClick={() => lastFailedMatch && void persistSingleMatch(lastFailedMatch)}
                          className="inline-flex items-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 cursor-pointer"
                        >
                          <CloudOff className="w-3.5 h-3.5" />
                          Erro ao salvar • Tentar novamente
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Baixar / Imprimir Súmula
                    </button>
                    {!isReadOnly && (
                      <button
                        type="button"
                        disabled={isResetting}
                        onClick={() => void handleResetCurrentMatch()}
                        className="px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 hover:bg-red-50 dark:hover:bg-red-500/15 border border-zinc-200 dark:border-zinc-800 hover:border-red-500/40 text-zinc-600 dark:text-zinc-400 hover:text-red-700 dark:hover:text-red-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Zerar
                      </button>
                    )}
                  </div>
                </div>

                {/* Resumo dinâmico das regras configuradas no torneio */}
                <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/90 dark:border-zinc-800/90 text-[11px] text-zinc-700 dark:text-zinc-300 flex-wrap">
                  <Shield className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <span className="font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider text-[10px]">
                    Regras Ativas:
                  </span>
                  <span className="font-medium">{rules.summaryText}</span>
                </div>
              </div>

              {/* Botões Retráteis de Pré-Jogo: Elenco/Camisas e Dados Oficiais */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setShowRostersPanel((v) => !v)}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    showRostersPanel
                      ? "bg-sky-50 border-[#00a2ff]/40 text-sky-950 dark:bg-[#00a2ff]/10 dark:text-white"
                      : "bg-white dark:bg-[#151519] border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-brand-electric dark:text-[#00a2ff]" />
                    <div>
                      <div className="text-xs font-black uppercase">
                        Elenco e Nº das Camisas
                      </div>
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        {futsalData.rosters.A.length} x {futsalData.rosters.B.length} atletas • Cap. / Gol.
                      </div>
                    </div>
                  </div>
                  {showRostersPanel ? (
                    <ChevronUp className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowOfficialsPanel((v) => !v)}
                  className={`flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                    showOfficialsPanel
                      ? "bg-emerald-50 border-emerald-500/40 text-emerald-950 dark:bg-emerald-500/10 dark:text-white"
                      : "bg-white dark:bg-[#151519] border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 hover:border-zinc-300 dark:hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <div>
                      <div className="text-xs font-black uppercase">
                        Dados Oficiais / Arbitragem
                      </div>
                      <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
                        Saída de bola, árbitros, mesário, técnicos e quadra
                      </div>
                    </div>
                  </div>
                  {showOfficialsPanel ? (
                    <ChevronUp className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-zinc-600 dark:text-zinc-400" />
                  )}
                </button>
              </div>

              {/* Painel Retrátil: Elencos e Numeração */}
              {showRostersPanel && (
                <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <p className="text-xs text-zinc-600 dark:text-zinc-400">
                      Defina os números das camisas (0–99), Capitão (<strong className="text-amber-800 dark:text-amber-300">C</strong>) e Goleiro (<strong className="text-emerald-800 dark:text-emerald-300">G</strong>). Reflete instantaneamente nos seletores de gols, cartões e impressão.
                    </p>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => void handleReloadEnrolledRosters()}
                        disabled={loadingRosterForMatch === selectedMatch.id}
                        className="px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${
                            loadingRosterForMatch === selectedMatch.id ? "animate-spin" : ""
                          }`}
                        />
                        Sincronizar inscritos
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {renderRosterEditor("A", teamAName)}
                    {renderRosterEditor("B", teamBName)}
                  </div>
                </div>
              )}

              {/* Painel Retrátil: Dados Oficiais / Arbitragem */}
              {showOfficialsPanel && (
                <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Saída de Bola
                      </label>
                      <select
                        disabled={isReadOnly}
                        value={futsalData.officials.kickoffTeam || ""}
                        onChange={(e) => handleUpdateOfficial("kickoffTeam", e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      >
                        <option value="">Não definido</option>
                        <option value="A">Equipe A — {teamAName}</option>
                        <option value="B">Equipe B — {teamBName}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Árbitro Principal
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={futsalData.officials.referee1 || ""}
                        onChange={(e) => handleUpdateOfficial("referee1", e.target.value)}
                        placeholder="Nome do 1º árbitro"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        2º Árbitro
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={futsalData.officials.referee2 || ""}
                        onChange={(e) => handleUpdateOfficial("referee2", e.target.value)}
                        placeholder="Nome do 2º árbitro"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Anotador / Mesário
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={futsalData.officials.scorekeeper || ""}
                        onChange={(e) => handleUpdateOfficial("scorekeeper", e.target.value)}
                        placeholder="Nome do mesário"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Técnico — {teamAName}
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={futsalData.officials.coachA || ""}
                        onChange={(e) => handleUpdateOfficial("coachA", e.target.value)}
                        placeholder="Nome do técnico A"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Técnico — {teamBName}
                      </label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={futsalData.officials.coachB || ""}
                        onChange={(e) => handleUpdateOfficial("coachB", e.target.value)}
                        placeholder="Nome do técnico B"
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-3">
                      <label className="block text-[10px] font-bold uppercase text-zinc-600 dark:text-zinc-400 mb-1">
                        Ginásio / Quadra e Observações
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={futsalData.officials.venue || ""}
                          onChange={(e) => handleUpdateOfficial("venue", e.target.value)}
                          placeholder="Ginásio / Quadra"
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                        />
                        <input
                          type="text"
                          disabled={isReadOnly}
                          value={futsalData.officials.notes || ""}
                          onChange={(e) => handleUpdateOfficial("notes", e.target.value)}
                          placeholder="Observações / ocorrências para a súmula..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Placar Principal + Controle de Período */}
              <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
                {/* Seletor de Período Ativo */}
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {availablePeriods.map((period) => {
                      const active = futsalData.currentPeriod === period;
                      return (
                        <button
                          key={period}
                          type="button"
                          disabled={isReadOnly || isCompleted}
                          onClick={() => handleSetPeriod(period)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer ${
                            active
                              ? "bg-emerald-500 text-zinc-950 shadow-sm shadow-emerald-500/30"
                              : "bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800 hover:text-zinc-900 dark:hover:text-white"
                          }`}
                        >
                          {formatFutsalPeriodLabel(period)}
                        </button>
                      );
                    })}
                  </div>

                  {isScheduled && !isReadOnly && (
                    <button
                      type="button"
                      onClick={handleStartCurrentMatch}
                      className="px-4 py-1.5 rounded-xl bg-brand-electric hover:bg-brand-electric-hover dark:bg-[#00a2ff] dark:hover:bg-[#008ee0] text-white text-xs font-black uppercase flex items-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      Iniciar Partida
                    </button>
                  )}
                  {isCompleted && (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-black uppercase">
                      <Lock className="w-3.5 h-3.5" />
                      Partida Oficializada
                    </span>
                  )}
                </div>

                {/* Placar Grande + Ações Rápidas por Equipe */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {(["A", "B"] as FutsalTeamSide[]).map((side) => {
                    const name = side === "A" ? teamAName : teamBName;
                    const score = side === "A" ? scoreA : scoreB;
                    const isAccentA = side === "A";

                    return (
                      <div
                        key={side}
                        className={`rounded-2xl border p-4 flex flex-col justify-between gap-4 ${
                          isAccentA
                            ? "bg-gradient-to-b from-[#00a2ff]/10 to-zinc-50 dark:to-zinc-900/60 border-[#00a2ff]/30"
                            : "bg-gradient-to-b from-amber-500/10 to-zinc-50 dark:to-zinc-900/60 border-amber-500/30"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span
                              className={`text-[10px] font-black uppercase tracking-wider ${
                                isAccentA ? "text-brand-electric dark:text-[#00a2ff]" : "text-amber-700 dark:text-amber-400"
                              }`}
                            >
                              Equipe {side}
                            </span>
                            <h3 className="text-base sm:text-lg font-black text-zinc-900 dark:text-white truncate">
                              {name}
                            </h3>
                          </div>
                          <div className="text-4xl sm:text-5xl font-black font-mono text-zinc-900 dark:text-white leading-none px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-950/80 border border-zinc-200 dark:border-zinc-800">
                            {score}
                          </div>
                        </div>

                        {!isReadOnly && !isCompleted && (
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setModalMinute("");
                                setQuickModal({ type: "GOAL", team: side });
                              }}
                              className="col-span-3 sm:col-span-1 py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-xs uppercase flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
                            >
                              <Plus className="w-4 h-4 stroke-[3]" />
                              Gol
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setModalMinute("");
                                setQuickModal({ type: "YELLOW_CARD", team: side });
                              }}
                              className="py-2.5 px-2 rounded-xl bg-yellow-100 dark:bg-yellow-400/15 hover:bg-yellow-200 dark:hover:bg-yellow-400/25 border border-yellow-400/40 text-yellow-800 dark:text-yellow-300 font-black text-xs uppercase flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                            >
                              <span className="w-2.5 h-3.5 rounded-[2px] bg-yellow-400 inline-block" />
                              Amarelo
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setModalMinute("");
                                setQuickModal({ type: "RED_CARD", team: side });
                              }}
                              className="py-2.5 px-2 rounded-xl bg-red-50 dark:bg-red-500/15 hover:bg-red-100 dark:hover:bg-red-500/25 border border-red-500/40 text-red-700 dark:text-red-300 font-black text-xs uppercase flex items-center justify-center gap-1.5 active:scale-95 transition-all cursor-pointer"
                            >
                              <span className="w-2.5 h-3.5 rounded-[2px] bg-red-500 inline-block" />
                              Vermelho
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Disputa de Pênaltis (Mata-Mata empatado) */}
                {showPenaltiesBox && (
                  <div className="rounded-2xl border border-amber-500/40 bg-amber-50 dark:bg-amber-500/5 p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs font-black uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Award className="w-4 h-4" />
                        Disputa de Pênaltis (Desempate Mata-Mata)
                      </span>
                      <span className="text-[11px] font-mono font-bold text-amber-800 dark:text-amber-200">
                        {penaltiesA} x {penaltiesB}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {(["A", "B"] as FutsalTeamSide[]).map((side) => {
                        const name = side === "A" ? teamAName : teamBName;
                        const val = side === "A" ? penaltiesA : penaltiesB;
                        return (
                          <div
                            key={`pen-${side}`}
                            className="flex items-center justify-between bg-white dark:bg-zinc-950/70 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3 py-2"
                          >
                            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate pr-2">
                              {name}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isReadOnly || isCompleted || val <= 0}
                                onClick={() => handleAdjustPenalties(side, -1)}
                                className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 disabled:opacity-30 text-zinc-900 dark:text-white font-black cursor-pointer"
                              >
                                -
                              </button>
                              <span className="w-8 text-center font-mono text-lg font-black text-amber-800 dark:text-amber-300">
                                {val}
                              </span>
                              <button
                                type="button"
                                disabled={isReadOnly || isCompleted}
                                onClick={() => handleAdjustPenalties(side, 1)}
                                className="w-8 h-8 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-30 text-zinc-950 font-black cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Faltas Acumulativas por Período */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {renderFoulCard("A", teamAName)}
                {renderFoulCard("B", teamBName)}
              </div>

              {/* Pedidos de Tempo (Timeouts) por Período */}
              {rules.timeoutsPerPeriod > 0 && (
                <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <Timer className="w-4 h-4 text-brand-electric dark:text-[#00a2ff]" />
                      Pedidos de Tempo ({rules.timeoutsPerPeriod} por período)
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(["A", "B"] as FutsalTeamSide[]).map((side) => {
                      const name = side === "A" ? teamAName : teamBName;
                      const toState = futsalData.timeouts[side];
                      return (
                        <div
                          key={`to-${side}`}
                          className="bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 space-y-2"
                        >
                          <div className="text-xs font-bold text-zinc-800 dark:text-zinc-200 truncate">
                            {name}
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            {(
                              [
                                { key: "p1", label: "1º Período" },
                                { key: "p2", label: "2º Período" },
                              ] as const
                            ).map(({ key, label }) => {
                              const entry = toState[key];
                              return (
                                <div
                                  key={`${side}-${key}`}
                                  className={`p-2 rounded-lg border space-y-1.5 ${
                                    entry.used
                                      ? "bg-sky-50 dark:bg-[#00a2ff]/10 border-[#00a2ff]/40"
                                      : "bg-zinc-100 dark:bg-zinc-950/60 border-zinc-200 dark:border-zinc-800"
                                  }`}
                                >
                                  <button
                                    type="button"
                                    disabled={isReadOnly || isCompleted}
                                    onClick={() => handleToggleTimeout(side, key)}
                                    className="w-full flex items-center justify-between text-[11px] font-bold cursor-pointer disabled:cursor-default"
                                  >
                                    <span className="text-zinc-700 dark:text-zinc-300">{label}</span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                        entry.used
                                          ? "bg-brand-electric dark:bg-[#00a2ff] text-white"
                                          : "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400"
                                      }`}
                                    >
                                      {entry.used ? "USADO" : "LIVRE"}
                                    </span>
                                  </button>
                                  {entry.used && (
                                    <input
                                      type="text"
                                      disabled={isReadOnly || isCompleted}
                                      placeholder="Min (opc.)"
                                      value={entry.minute || ""}
                                      onChange={(e) =>
                                        handleTimeoutMinuteChange(side, key, e.target.value)
                                      }
                                      className="w-full px-2 py-1 rounded bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-[11px] font-mono text-zinc-900 dark:text-white placeholder-zinc-500 focus:outline-none focus:border-[#00a2ff]"
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Linha do Tempo / Eventos da Partida */}
              <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Linha do Tempo da Partida
                  </h4>
                  <span className="text-[11px] font-bold text-zinc-500">
                    {futsalData.events.length}{" "}
                    {futsalData.events.length === 1 ? "evento" : "eventos"}
                  </span>
                </div>

                {futsalData.events.length === 0 ? (
                  <div className="text-center py-6 px-4 rounded-xl bg-zinc-50 dark:bg-zinc-900/40 border border-dashed border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500">
                    Nenhum gol, cartão ou pedido de tempo registrado ainda.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                    {[...futsalData.events].reverse().map((evt) => {
                      const sideTeamName = evt.team === "A" ? teamAName : teamBName;
                      const badge =
                        evt.type === "GOAL"
                          ? { label: "GOL", cls: "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border-emerald-500/40" }
                          : evt.type === "OWN_GOAL"
                          ? { label: "GOL CONTRA", cls: "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 border-emerald-500/30" }
                          : evt.type === "YELLOW_CARD"
                          ? { label: "AMARELO", cls: "bg-yellow-100 dark:bg-yellow-400/20 text-yellow-800 dark:text-yellow-300 border-yellow-400/40" }
                          : evt.type === "SECOND_YELLOW_RED"
                          ? { label: "2º AMA → VERM", cls: "bg-red-100 dark:bg-red-500/25 text-red-800 dark:text-red-200 border-red-500/50" }
                          : evt.type === "RED_CARD"
                          ? { label: "VERMELHO", cls: "bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40" }
                          : { label: "TEMPO", cls: "bg-sky-100 dark:bg-[#00a2ff]/20 text-sky-900 dark:text-[#00a2ff] border-[#00a2ff]/40" };

                      return (
                        <div
                          key={evt.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200 dark:border-zinc-800 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10px] font-black uppercase ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-zinc-600 dark:text-zinc-400">
                              {formatFutsalPeriodShort(evt.period)}
                              {evt.minute ? ` ${evt.minute}'` : ""}
                            </span>
                            <span className="font-bold text-zinc-900 dark:text-white truncate">
                              {evt.type === "TIMEOUT"
                                ? `Pedido de tempo • ${sideTeamName}`
                                : `${evt.playerNumber ? `#${evt.playerNumber} ` : ""}${
                                    evt.playerName || "Sem autor"
                                  }`}
                            </span>
                            {evt.type !== "TIMEOUT" && (
                              <span className="text-[11px] text-zinc-600 dark:text-zinc-400 truncate">
                                ({sideTeamName})
                              </span>
                            )}
                          </div>

                          {!isReadOnly && !isCompleted && (
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(evt.id)}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer shrink-0"
                              title="Remover evento (recalcula placar se for gol)"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Botão Oficializar / Encerrar Partida */}
              {!isReadOnly && !isCompleted && (
                <div className="bg-white dark:bg-[#151519] border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-xs text-zinc-600 dark:text-zinc-400">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 block">
                      Encerramento Oficial da Súmula
                    </span>
                    Salva o placar ({scoreA} x {scoreB}
                    {penaltiesA > 0 || penaltiesB > 0
                      ? ` • Pên. ${penaltiesA} x ${penaltiesB}`
                      : ""}
                    ) e atualiza a tabela / chaveamento automaticamente.
                  </div>
                  <button
                    type="button"
                    disabled={isFinishing}
                    onClick={() => void handleCompleteMatch()}
                    className="w-full sm:w-auto px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-zinc-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 cursor-pointer shrink-0"
                  >
                    <CheckCircle className="w-4 h-4" />
                    {isFinishing
                      ? "Oficializando..."
                      : "Encerrar Partida e Oficializar Resultado"}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Modal Ultrarrápido para Registro de Gol ou Cartão */}
      {quickModal && selectedMatch && (
        <div
          className="print:hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQuickModal(null)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#16161b] border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-black uppercase text-zinc-900 dark:text-white">
                  {quickModal.type === "GOAL"
                    ? "⚽ Registrar Gol"
                    : quickModal.type === "YELLOW_CARD"
                    ? "🟨 Cartão Amarelo"
                    : "🟥 Cartão Vermelho"}
                </h3>
                <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                  {quickModal.team === "A" ? teamAName : teamBName} •{" "}
                  {formatFutsalPeriodLabel(futsalData.currentPeriod)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickModal(null)}
                className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Minuto opcional */}
              <div className="flex items-center gap-3">
                <label className="text-xs font-bold text-zinc-600 dark:text-zinc-400 shrink-0">
                  Minuto (opcional):
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="Ex: 14"
                  value={modalMinute}
                  onChange={(e) => setModalMinute(e.target.value.slice(0, 5))}
                  className="w-24 px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 font-mono text-xs text-zinc-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                />
              </div>

              {/* Opções rápidas para GOL */}
              {quickModal.type === "GOAL" && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmGoal({
                        scoringTeam: quickModal.team,
                        player: null,
                        minute: modalMinute,
                      })
                    }
                    className="px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-100 text-xs font-bold text-center cursor-pointer"
                  >
                    Gol sem autor especificado
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleConfirmGoal({
                        scoringTeam: quickModal.team,
                        isOwnGoal: true,
                        minute: modalMinute,
                      })
                    }
                    className="px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs font-bold text-center cursor-pointer"
                  >
                    Gol Contra (adversário)
                  </button>
                </div>
              )}

              {/* Lista de Atletas da Equipe */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase text-zinc-600 dark:text-zinc-400">
                  <span>Selecionar Atleta</span>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickModal(null);
                      setShowRostersPanel(true);
                    }}
                    className="text-brand-electric dark:text-[#00a2ff] hover:underline cursor-pointer normal-case"
                  >
                    Editar elenco / camisas
                  </button>
                </div>

                {futsalData.rosters[quickModal.team].length === 0 ? (
                  <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-dashed border-zinc-200 dark:border-zinc-800 text-center text-xs text-zinc-500">
                    Nenhum atleta cadastrado no elenco desta equipe ainda.
                    {quickModal.type !== "GOAL" && (
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmCard({
                            team: quickModal.team,
                            cardType: quickModal.type as "YELLOW_CARD" | "RED_CARD",
                            player: null,
                            minute: modalMinute,
                          })
                        }
                        className="mt-2 block mx-auto px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-bold cursor-pointer"
                      >
                        Registrar cartão sem atleta
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto pr-1">
                    {futsalData.rosters[quickModal.team].map((player) => {
                      const disc = computeFutsalPlayerDiscipline(
                        futsalData.events,
                        quickModal.team,
                        player.id,
                        player.name
                      );
                      const willTriggerSecondYellow =
                        quickModal.type === "YELLOW_CARD" && disc.yellows >= 1 && !disc.isExpelled;

                      return (
                        <button
                          key={player.id}
                          type="button"
                          onClick={() => {
                            if (quickModal.type === "GOAL") {
                              handleConfirmGoal({
                                scoringTeam: quickModal.team,
                                player,
                                minute: modalMinute,
                              });
                            } else {
                              handleConfirmCard({
                                team: quickModal.team,
                                cardType: quickModal.type,
                                player,
                                minute: modalMinute,
                              });
                            }
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                            disc.isExpelled
                              ? "bg-red-50 dark:bg-red-500/10 border-red-500/30 text-red-700 dark:text-red-300"
                              : "bg-white dark:bg-zinc-900 hover:bg-zinc-200 dark:hover:bg-zinc-800 border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-white"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-7 rounded-lg bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 font-mono text-xs font-black flex items-center justify-center shrink-0">
                              {player.number ? `#${player.number}` : "—"}
                            </span>
                            <span className="text-xs font-bold truncate">
                              {player.name}
                              {player.isCaptain ? " (C)" : ""}
                              {player.isGoalkeeper ? " (G)" : ""}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {willTriggerSecondYellow && (
                              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase">
                                2º Ama → Verm
                              </span>
                            )}
                            {disc.yellows > 0 && !willTriggerSecondYellow && (
                              <span className="px-1.5 py-0.5 rounded bg-yellow-400 text-zinc-950 text-[9px] font-black">
                                {disc.yellows}A
                              </span>
                            )}
                            {disc.isExpelled && (
                              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-black uppercase">
                                EXPULSO
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Súmula Oficial de Impressão A4 (visível apenas em @media print) */}
      {selectedMatch && (
        <FutsalPrintSheet
          tournament={tournament}
          match={selectedMatch}
          teamAName={teamAName}
          teamBName={teamBName}
          scoreA={scoreA}
          scoreB={scoreB}
          penaltiesA={penaltiesA}
          penaltiesB={penaltiesB}
          futsalData={futsalData}
          rules={rules}
        />
      )}
    </>
  );
}
