"use client";

import React from "react";
import { Match, Tournament } from "@/types";
import {
  FutsalMatchData,
  FutsalPlayer,
  FutsalResolvedRules,
  FutsalTeamSide,
  computeFutsalPlayerDiscipline,
  formatFutsalPeriodShort,
} from "@/types/futsal";
import { formatMatchPhase, formatCategoryOrModalityType } from "@/lib/labels";

interface FutsalPrintSheetProps {
  tournament?: Tournament | null;
  match: Match;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  penaltiesA: number;
  penaltiesB: number;
  futsalData: FutsalMatchData;
  rules: FutsalResolvedRules;
}

const TOTAL_PLAYER_ROWS = 14;
const TOTAL_GOAL_SLOTS = 20;

export default function FutsalPrintSheet({
  tournament,
  match,
  teamAName,
  teamBName,
  scoreA,
  scoreB,
  penaltiesA,
  penaltiesB,
  futsalData,
  rules,
}: FutsalPrintSheetProps) {
  const matchNumber =
    (match as any).match_order ||
    (match as any).details?.match_number ||
    match.tableNumber ||
    "";
  const phaseLabel = match.group_name
    ? `Fase de Grupos • ${match.group_name}`
    : formatMatchPhase(match.phase || "Eliminatória");

  const formattedDate = (() => {
    const raw = tournament?.start_date;
    if (!raw) return new Date().toLocaleDateString("pt-BR");
    const parsed = new Date(`${String(raw).slice(0, 10)}T12:00:00`);
    return Number.isNaN(parsed.getTime()) ? String(raw) : parsed.toLocaleDateString("pt-BR");
  })();

  const venue = futsalData.officials.venue || tournament?.location || "";
  const category = formatCategoryOrModalityType(tournament?.gender_category || "Livre");
  const foulSlots = Array.from({ length: Math.max(5, rules.foulLimit) }, (_, i) => i + 1);
  const goalSlots = Array.from({ length: TOTAL_GOAL_SLOTS }, (_, i) => i + 1);

  const renderTeamBlock = (side: FutsalTeamSide, teamName: string, coachName: string) => {
    const roster: FutsalPlayer[] = futsalData.rosters[side] || [];
    const paddedRows: (FutsalPlayer | null)[] = Array.from(
      { length: Math.max(TOTAL_PLAYER_ROWS, roster.length) },
      (_, idx) => roster[idx] || null
    );

    const teamGoals = futsalData.events.filter(
      (e) => (e.type === "GOAL" || e.type === "OWN_GOAL") && e.team === side
    );
    const fouls = futsalData.fouls[side];
    const timeouts = futsalData.timeouts[side];
    const captain = roster.find((p) => p.isCaptain);

    return (
      <div className="border-2 border-black bg-white text-black break-inside-avoid">
        {/* Cabeçalho da Equipe */}
        <div className="flex items-center justify-between bg-zinc-200 px-2.5 py-1.5 border-b-2 border-black">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[10px] font-black uppercase tracking-wider px-1.5 py-0.5 bg-black text-white">
              EQUIPE {side}
            </span>
            <span className="text-xs font-black uppercase truncate">{teamName}</span>
          </div>
          {futsalData.officials.kickoffTeam === side && (
            <span className="text-[9px] font-bold uppercase border border-black px-1.5 py-0.5 bg-white">
              SAÍDA DE BOLA
            </span>
          )}
        </div>

        <div className="grid grid-cols-12">
          {/* Tabela de Atletas (7 colunas) */}
          <div className="col-span-7 border-r border-black">
            <table className="w-full border-collapse text-[9.5px]">
              <thead>
                <tr className="bg-zinc-100 border-b border-black">
                  <th className="border-r border-black px-1 py-1 w-8 text-center font-black">Nº</th>
                  <th className="border-r border-black px-1.5 py-1 text-left font-black">
                    ATLETA (C = Cap. / G = Gol.)
                  </th>
                  <th className="border-r border-black px-1 py-1 w-10 text-center font-black">
                    AMA
                  </th>
                  <th className="px-1 py-1 w-8 text-center font-black">VERM</th>
                </tr>
              </thead>
              <tbody>
                {paddedRows.map((player, idx) => {
                  const discipline = player
                    ? computeFutsalPlayerDiscipline(futsalData.events, side, player.id, player.name)
                    : { yellows: 0, reds: 0, hasSecondYellow: false, isExpelled: false };
                  return (
                    <tr key={player?.id || `blank-${side}-${idx}`} className="border-b border-black/60 h-[18px]">
                      <td className="border-r border-black px-1 text-center font-mono font-bold">
                        {player?.number || ""}
                      </td>
                      <td className="border-r border-black px-1.5 font-medium truncate max-w-[160px]">
                        {player ? (
                          <span>
                            {player.name}
                            {player.isCaptain ? " (C)" : ""}
                            {player.isGoalkeeper ? " (G)" : ""}
                          </span>
                        ) : (
                          ""
                        )}
                      </td>
                      <td className="border-r border-black px-1 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <span className="inline-block w-3 h-3 border border-black text-[8px] leading-[10px] font-black">
                            {discipline.yellows >= 1 ? "X" : ""}
                          </span>
                          <span className="inline-block w-3 h-3 border border-black text-[8px] leading-[10px] font-black">
                            {discipline.yellows >= 2 ? "X" : ""}
                          </span>
                        </div>
                      </td>
                      <td className="px-1 text-center">
                        <span className="inline-block w-3 h-3 border border-black text-[8px] leading-[10px] font-black">
                          {discipline.reds >= 1 || discipline.isExpelled ? "X" : ""}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {/* Comissão Técnica e Assinaturas */}
            <div className="p-1.5 space-y-1 text-[9px] bg-zinc-50 border-t border-black">
              <div className="flex items-center gap-1">
                <span className="font-black uppercase shrink-0">Técnico:</span>
                <span className="border-b border-black/70 flex-1 min-h-[12px] px-1">
                  {coachName}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="font-black uppercase shrink-0">Capitão:</span>
                <span className="border-b border-black/70 flex-1 min-h-[12px] px-1">
                  {captain ? `${captain.number ? `#${captain.number} ` : ""}${captain.name}` : ""}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="font-black uppercase shrink-0">Auxiliar / Massagista:</span>
                <span className="border-b border-black/70 flex-1 min-h-[12px]" />
              </div>
            </div>
          </div>

          {/* Faltas, Pedidos de Tempo e Gols (5 colunas) */}
          <div className="col-span-5 flex flex-col justify-between">
            {/* Faltas Acumulativas */}
            <div className="p-1.5 border-b border-black">
              <div className="text-[9px] font-black uppercase tracking-wider mb-1 text-center bg-zinc-100 py-0.5 border border-black">
                Faltas Acumulativas (Limite: {rules.foulLimit})
              </div>
              <div className="space-y-1 text-[9px]">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold uppercase w-14 shrink-0">1º Período</span>
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {foulSlots.map((n) => (
                      <span
                        key={`f1-${side}-${n}`}
                        className={`w-4 h-4 border border-black flex items-center justify-center font-mono text-[8.5px] font-black ${
                          fouls.p1 >= n ? "bg-black text-white" : "bg-white text-black"
                        }`}
                      >
                        {fouls.p1 >= n ? "X" : n}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-1">
                  <span className="font-bold uppercase w-14 shrink-0">2º Período</span>
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {foulSlots.map((n) => (
                      <span
                        key={`f2-${side}-${n}`}
                        className={`w-4 h-4 border border-black flex items-center justify-center font-mono text-[8.5px] font-black ${
                          fouls.p2 >= n ? "bg-black text-white" : "bg-white text-black"
                        }`}
                      >
                        {fouls.p2 >= n ? "X" : n}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Pedidos de Tempo */}
            <div className="p-1.5 border-b border-black">
              <div className="text-[9px] font-black uppercase tracking-wider mb-1 text-center bg-zinc-100 py-0.5 border border-black">
                Pedidos de Tempo
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[9px]">
                <div className="border border-black px-1.5 py-1 flex items-center justify-between">
                  <span className="font-bold">1º Per.:</span>
                  <span className="font-mono font-black">
                    {timeouts.p1.used ? (timeouts.p1.minute ? `${timeouts.p1.minute}'` : "USADO") : "___"}
                  </span>
                </div>
                <div className="border border-black px-1.5 py-1 flex items-center justify-between">
                  <span className="font-bold">2º Per.:</span>
                  <span className="font-mono font-black">
                    {timeouts.p2.used ? (timeouts.p2.minute ? `${timeouts.p2.minute}'` : "USADO") : "___"}
                  </span>
                </div>
              </div>
            </div>

            {/* Quadro de Gols (1 a 20) */}
            <div className="p-1.5 flex-1">
              <div className="text-[9px] font-black uppercase tracking-wider mb-1 text-center bg-zinc-100 py-0.5 border border-black">
                Gols ({teamGoals.length}) — Nº Camisa / Período
              </div>
              <div className="grid grid-cols-4 gap-0.5 text-[8.5px]">
                {goalSlots.map((slotNum, idx) => {
                  const goal = teamGoals[idx];
                  const label = goal
                    ? goal.type === "OWN_GOAL"
                      ? `GC ${formatFutsalPeriodShort(goal.period)}`
                      : `${goal.playerNumber ? `#${goal.playerNumber}` : "—"} ${formatFutsalPeriodShort(goal.period)}${goal.minute ? ` ${goal.minute}'` : ""}`
                    : "";
                  return (
                    <div
                      key={`goal-${side}-${slotNum}`}
                      className="border border-black/80 px-1 py-0.5 min-h-[22px] flex flex-col justify-between"
                    >
                      <span className="text-[7px] font-bold text-zinc-600 leading-none">
                        {slotNum}
                      </span>
                      <span className="font-mono font-black text-[8px] leading-tight truncate">
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="hidden print:block w-full bg-white text-black p-2 font-sans">
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 8mm;
          }
          body {
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}</style>

      {/* Cabeçalho Oficial da Súmula de Futsal */}
      <div className="border-2 border-black mb-2">
        <div className="bg-black text-white px-3 py-1.5 flex items-center justify-between">
          <div>
            <div className="text-[9px] uppercase tracking-widest font-bold opacity-80">
              SportConnect • Súmula Oficial de Futsal
            </div>
            <div className="text-sm font-black uppercase tracking-tight">
              {tournament?.name || "Campeonato de Futsal"}
            </div>
          </div>
          <div className="text-right text-[10px]">
            <div className="font-black uppercase">
              {matchNumber ? `JOGO Nº ${matchNumber}` : "SÚMULA DE JOGO"}
            </div>
            <div className="font-semibold opacity-90">{phaseLabel}</div>
          </div>
        </div>

        {/* Placar Oficial */}
        <div className="grid grid-cols-12 items-center border-b border-black bg-zinc-50 px-3 py-2">
          <div className="col-span-4 text-right pr-2">
            <div className="text-[9px] font-bold uppercase text-zinc-600">Equipe A</div>
            <div className="text-sm font-black uppercase leading-tight">{teamAName}</div>
          </div>
          <div className="col-span-4 flex flex-col items-center justify-center">
            <div className="flex items-center gap-2">
              <span className="w-10 h-9 border-2 border-black bg-white flex items-center justify-center text-xl font-black font-mono">
                {scoreA}
              </span>
              <span className="text-base font-black">X</span>
              <span className="w-10 h-9 border-2 border-black bg-white flex items-center justify-center text-xl font-black font-mono">
                {scoreB}
              </span>
            </div>
            {(penaltiesA > 0 || penaltiesB > 0) && (
              <div className="text-[9px] font-black uppercase mt-1">
                Pênaltis: {penaltiesA} x {penaltiesB}
              </div>
            )}
          </div>
          <div className="col-span-4 text-left pl-2">
            <div className="text-[9px] font-bold uppercase text-zinc-600">Equipe B</div>
            <div className="text-sm font-black uppercase leading-tight">{teamBName}</div>
          </div>
        </div>

        {/* Metadados da Partida e Arbitragem */}
        <div className="grid grid-cols-4 border-b border-black text-[9.5px]">
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Categoria / Modalidade</span>
            <span className="font-bold">Futsal • {category}</span>
          </div>
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Ginásio / Local</span>
            <span className="font-bold">{venue || "________________"}</span>
          </div>
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Data</span>
            <span className="font-bold">{formattedDate}</span>
          </div>
          <div className="p-1.5">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Regras Ativas</span>
            <span className="font-bold">
              {rules.periods}x{rules.periodDurationMinutes}min • {rules.foulLimit} faltas
            </span>
          </div>
        </div>

        <div className="grid grid-cols-4 text-[9.5px]">
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Árbitro Principal</span>
            <span className="font-semibold">{futsalData.officials.referee1 || "________________"}</span>
          </div>
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">2º Árbitro</span>
            <span className="font-semibold">{futsalData.officials.referee2 || "________________"}</span>
          </div>
          <div className="p-1.5 border-r border-black">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Anotador / Mesário</span>
            <span className="font-semibold">{futsalData.officials.scorekeeper || "________________"}</span>
          </div>
          <div className="p-1.5">
            <span className="font-black uppercase block text-[8px] text-zinc-600">Cronometrista</span>
            <span className="font-semibold">{futsalData.officials.timekeeper || "________________"}</span>
          </div>
        </div>
      </div>

      {/* Blocos das Equipes */}
      <div className="space-y-2">
        {renderTeamBlock("A", teamAName, futsalData.officials.coachA || "")}
        {renderTeamBlock("B", teamBName, futsalData.officials.coachB || "")}
      </div>

      {/* Relatório / Observações e Assinaturas */}
      <div className="mt-2 border-2 border-black p-2 break-inside-avoid">
        <div className="text-[9px] font-black uppercase mb-1">
          Observações / Ocorrências da Arbitragem:
        </div>
        <div className="min-h-[28px] text-[9.5px] border-b border-black/40 pb-1 mb-3">
          {futsalData.officials.notes || ""}
        </div>

        <div className="grid grid-cols-5 gap-3 pt-2 text-center text-[8.5px]">
          <div>
            <div className="border-t border-black pt-0.5 font-bold uppercase">Árbitro Principal</div>
          </div>
          <div>
            <div className="border-t border-black pt-0.5 font-bold uppercase">2º Árbitro</div>
          </div>
          <div>
            <div className="border-t border-black pt-0.5 font-bold uppercase">Anotador / Mesário</div>
          </div>
          <div>
            <div className="border-t border-black pt-0.5 font-bold uppercase">Capitão Equipe A</div>
          </div>
          <div>
            <div className="border-t border-black pt-0.5 font-bold uppercase">Capitão Equipe B</div>
          </div>
        </div>
      </div>
    </div>
  );
}
