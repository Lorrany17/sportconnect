"use client";

import React from "react";
import { Match } from "@/types";
import {
  extractFutsalData,
  formatFutsalPeriodShort,
  computeFutsalPlayerDiscipline,
} from "@/types/futsal";
import { AlertTriangle, Clock, Shield, Timer, Users } from "lucide-react";

interface FutsalMatchDetailsProps {
  match: Match | Record<string, any>;
  team1Name: string;
  team2Name: string;
  score1: number;
  score2: number;
  penA: number | null;
  penB: number | null;
}

export default function FutsalMatchDetails({
  match,
  team1Name,
  team2Name,
  score1,
  score2,
  penA,
  penB,
}: FutsalMatchDetailsProps) {
  const futsal = extractFutsalData(match);

  const goalsA = futsal.events.filter(
    (e) => (e.type === "GOAL" || e.type === "OWN_GOAL") && e.team === "A"
  );
  const goalsB = futsal.events.filter(
    (e) => (e.type === "GOAL" || e.type === "OWN_GOAL") && e.team === "B"
  );
  const cards = futsal.events.filter(
    (e) =>
      e.type === "YELLOW_CARD" ||
      e.type === "RED_CARD" ||
      e.type === "SECOND_YELLOW_RED"
  );

  const hasFouls =
    futsal.fouls.A.p1 > 0 ||
    futsal.fouls.A.p2 > 0 ||
    futsal.fouls.B.p1 > 0 ||
    futsal.fouls.B.p2 > 0;
  const hasTimeouts =
    futsal.timeouts.A.p1.used ||
    futsal.timeouts.A.p2.used ||
    futsal.timeouts.B.p1.used ||
    futsal.timeouts.B.p2.used;
  const hasRosters = futsal.rosters.A.length > 0 || futsal.rosters.B.length > 0;
  const hasAnyTechnicalData =
    goalsA.length > 0 ||
    goalsB.length > 0 ||
    cards.length > 0 ||
    hasFouls ||
    hasTimeouts ||
    hasRosters;

  return (
    <div className="space-y-4">
      {/* Tempo Regulamentar e Pênaltis */}
      <div className="space-y-2">
        <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 flex items-center justify-between">
          <div>
            <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200 block">
              Tempo Regulamentar
            </span>
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Placar de gols • Período atual: {formatFutsalPeriodShort(futsal.currentPeriod)}
            </span>
          </div>
          <div className="flex items-center gap-2 font-mono text-sm font-black px-3 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
            <span
              className={
                score1 > score2
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-zinc-700 dark:text-zinc-300"
              }
            >
              {score1}
            </span>
            <span className="text-zinc-400 dark:text-zinc-600">-</span>
            <span
              className={
                score2 > score1
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-zinc-700 dark:text-zinc-300"
              }
            >
              {score2}
            </span>
          </div>
        </div>

        {penA !== null && penB !== null && (penA > 0 || penB > 0) && (
          <div className="border border-amber-500/30 bg-amber-500/5 dark:bg-[#18181c] rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-amber-600 dark:text-amber-300 block">
                Disputa de Pênaltis
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Vencedor nos pênaltis: {penA > penB ? team1Name : team2Name}
              </span>
            </div>
            <div className="flex items-center gap-2 font-mono text-sm font-black px-3 py-1 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
              <span
                className={
                  penA > penB
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-zinc-700 dark:text-zinc-300"
                }
              >
                {penA}
              </span>
              <span className="text-zinc-400 dark:text-zinc-600">-</span>
              <span
                className={
                  penB > penA
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-zinc-700 dark:text-zinc-300"
                }
              >
                {penB}
              </span>
            </div>
          </div>
        )}
      </div>

      {!hasAnyTechnicalData ? (
        <div className="bg-zinc-50 dark:bg-[#18181c] border border-dashed border-zinc-300 dark:border-zinc-800 rounded-2xl p-6 text-center text-xs text-zinc-500 flex flex-col items-center justify-center gap-2">
          <Clock className="w-6 h-6 text-zinc-400 dark:text-zinc-600" />
          <p className="font-semibold text-zinc-700 dark:text-zinc-400">
            Nenhum evento técnico de Futsal registrado ainda.
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-600">
            Gols, artilheiros, cartões, faltas acumulativas e pedidos de tempo aparecerão aqui em tempo real.
          </p>
        </div>
      ) : (
        <>
          {/* Gols e Artilheiros */}
          {(goalsA.length > 0 || goalsB.length > 0) && (
            <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                ⚽ Gols e Artilheiros
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { name: team1Name, goals: goalsA, accent: "text-brand-electric dark:text-[#00a2ff]" },
                  { name: team2Name, goals: goalsB, accent: "text-amber-600 dark:text-amber-400" },
                ].map((col, idx) => (
                  <div
                    key={`gcol-${idx}`}
                    className="bg-white dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800/80 rounded-lg p-2.5 space-y-1.5"
                  >
                    <div className={`text-[11px] font-black truncate ${col.accent}`}>
                      {col.name} ({col.goals.length})
                    </div>
                    {col.goals.length === 0 ? (
                      <p className="text-[11px] text-zinc-500 italic">Sem gols</p>
                    ) : (
                      <ul className="space-y-1">
                        {col.goals.map((g) => (
                          <li
                            key={g.id}
                            className="text-xs text-zinc-800 dark:text-zinc-200 flex items-center justify-between gap-2"
                          >
                            <span className="truncate font-medium">
                              {g.type === "OWN_GOAL"
                                ? "Gol Contra"
                                : `${g.playerNumber ? `#${g.playerNumber} ` : ""}${
                                    g.playerName || "Sem autor especificado"
                                  }`}
                            </span>
                            <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                              {formatFutsalPeriodShort(g.period)}
                              {g.minute ? ` ${g.minute}'` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cartões Disciplinares */}
          {cards.length > 0 && (
            <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Cartões Disciplinares ({cards.length})
              </h5>
              <div className="space-y-1.5">
                {cards.map((c) => {
                  const tName = c.team === "A" ? team1Name : team2Name;
                  const badge =
                    c.type === "YELLOW_CARD"
                      ? {
                          text: "Amarelo",
                          cls: "bg-yellow-400/25 text-yellow-800 dark:text-yellow-300 border-yellow-500/40",
                        }
                      : c.type === "SECOND_YELLOW_RED"
                      ? {
                          text: "2º Amarelo → Vermelho",
                          cls: "bg-red-500/20 text-red-700 dark:text-red-200 border-red-500/50",
                        }
                      : {
                          text: "Vermelho",
                          cls: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/40",
                        };

                  return (
                    <div
                      key={c.id}
                      className="flex items-center justify-between gap-2 bg-white dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800/80 rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[9px] font-black uppercase ${badge.cls}`}
                        >
                          {badge.text}
                        </span>
                        <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate">
                          {c.playerNumber ? `#${c.playerNumber} ` : ""}
                          {c.playerName || "Atleta"}
                        </span>
                        <span className="text-[11px] text-zinc-500 truncate">
                          ({tName})
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400 shrink-0">
                        {formatFutsalPeriodShort(c.period)}
                        {c.minute ? ` ${c.minute}'` : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Faltas Acumulativas e Pedidos de Tempo */}
          {(hasFouls || hasTimeouts) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2">
                <h5 className="text-[11px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                  Faltas Acumulativas
                </h5>
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between bg-white dark:bg-zinc-900/60 border border-zinc-200/70 dark:border-transparent rounded-lg px-2.5 py-1.5">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate pr-2">
                      {team1Name}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 shrink-0">
                      1ºT: <strong>{futsal.fouls.A.p1}</strong> • 2ºT:{" "}
                      <strong>{futsal.fouls.A.p2}</strong>
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-white dark:bg-zinc-900/60 border border-zinc-200/70 dark:border-transparent rounded-lg px-2.5 py-1.5">
                    <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate pr-2">
                      {team2Name}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 shrink-0">
                      1ºT: <strong>{futsal.fouls.B.p1}</strong> • 2ºT:{" "}
                      <strong>{futsal.fouls.B.p2}</strong>
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2">
                <h5 className="text-[11px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                  <Timer className="w-3.5 h-3.5 text-brand-electric dark:text-[#00a2ff]" />
                  Pedidos de Tempo
                </h5>
                <div className="space-y-1.5 text-xs">
                  {(
                    [
                      { name: team1Name, to: futsal.timeouts.A },
                      { name: team2Name, to: futsal.timeouts.B },
                    ] as const
                  ).map((row, idx) => (
                    <div
                      key={`to-row-${idx}`}
                      className="flex items-center justify-between bg-white dark:bg-zinc-900/60 border border-zinc-200/70 dark:border-transparent rounded-lg px-2.5 py-1.5"
                    >
                      <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate pr-2">
                        {row.name}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 shrink-0">
                        1ºT:{" "}
                        {row.to.p1.used
                          ? row.to.p1.minute
                            ? `${row.to.p1.minute}'`
                            : "Usado"
                          : "—"}{" "}
                        • 2ºT:{" "}
                        {row.to.p2.used
                          ? row.to.p2.minute
                            ? `${row.to.p2.minute}'`
                            : "Usado"
                          : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Elenco com Numeração */}
          {hasRosters && (
            <div className="bg-zinc-50 dark:bg-[#18181c] border border-zinc-200 dark:border-zinc-800 rounded-xl p-3.5 space-y-2.5">
              <h5 className="text-[11px] font-black uppercase tracking-wider text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-brand-electric dark:text-[#00a2ff]" />
                Elenco Relacionado
              </h5>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { side: "A" as const, name: team1Name, list: futsal.rosters.A },
                  { side: "B" as const, name: team2Name, list: futsal.rosters.B },
                ].map((group) => (
                  <div
                    key={`roster-${group.side}`}
                    className="bg-white dark:bg-zinc-900/50 border border-zinc-200 dark:border-zinc-800/80 rounded-lg p-2.5 space-y-1"
                  >
                    <div className="text-[11px] font-black text-zinc-800 dark:text-zinc-300 truncate mb-1">
                      {group.name}
                    </div>
                    {group.list.length === 0 ? (
                      <p className="text-[11px] text-zinc-500 italic">Não informado</p>
                    ) : (
                      <div className="space-y-1">
                        {group.list.map((p) => {
                          const disc = computeFutsalPlayerDiscipline(
                            futsal.events,
                            group.side,
                            p.id,
                            p.name
                          );
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span
                                className={`truncate ${
                                  disc.isExpelled
                                    ? "text-red-600 dark:text-red-300 line-through"
                                    : "text-zinc-700 dark:text-zinc-300"
                                }`}
                              >
                                <span className="font-mono font-black text-zinc-500 dark:text-zinc-400 mr-1.5">
                                  {p.number ? `#${p.number}` : "—"}
                                </span>
                                {p.name}
                                {p.isCaptain ? " (C)" : ""}
                                {p.isGoalkeeper ? " (G)" : ""}
                              </span>
                              <span className="flex items-center gap-1 shrink-0">
                                {disc.yellows > 0 && (
                                  <span className="px-1 rounded bg-yellow-400 text-zinc-950 text-[9px] font-black">
                                    {disc.yellows}A
                                  </span>
                                )}
                                {disc.isExpelled && (
                                  <span className="px-1 rounded bg-red-600 text-white text-[9px] font-black">
                                    V
                                  </span>
                                )}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
