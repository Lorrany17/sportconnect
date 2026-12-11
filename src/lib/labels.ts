/**
 * Utilitário centralizado de formatação visual em Português-BR.
 *
 * REGRA DE SEGURANÇA:
 * Estas funções atuam EXCLUSIVAMENTE na camada visual (JSX / Impressão / PDF).
 * Nunca devem ser usadas para alterar valores gravados no banco ou comparações lógicas.
 */

function normalizeKey(value?: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string" && typeof value !== "number") return "";
  try {
    return String(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .trim()
      .toUpperCase()
      .replace(/[\s\-]+/g, "_")
      .replace(/_+/g, "_");
  } catch {
    return "";
  }
}

function titleFallback(value?: unknown, defaultText = ""): string {
  if (value === null || value === undefined) return defaultText;
  if (typeof value !== "string" && typeof value !== "number") return defaultText;
  const trimmed = String(value).trim();
  return trimmed || defaultText;
}

export function formatTournamentFormat(format?: string | null): string {
  const key = normalizeKey(format);
  if (!key) return "Mata-Mata";

  const map: Record<string, string> = {
    KNOCKOUT: "Mata-Mata",
    SINGLE_ELIMINATION: "Mata-Mata",
    ELIMINATION: "Mata-Mata",
    MATA_MATA: "Mata-Mata",
    DOUBLE_ELIMINATION: "Dupla Eliminação",
    GROUPS_KNOCKOUT: "Fase de Grupos + Mata-Mata",
    GROUPS_AND_KNOCKOUT: "Fase de Grupos + Mata-Mata",
    GROUP_KNOCKOUT: "Fase de Grupos + Mata-Mata",
    GRUPOS_MATA_MATA: "Fase de Grupos + Mata-Mata",
    GROUPS: "Fase de Grupos",
    GROUP_STAGE: "Fase de Grupos",
    FASE_DE_GRUPOS: "Fase de Grupos",
    ROUND_ROBIN: "Pontos Corridos",
    LEAGUE: "Pontos Corridos",
    POINTS: "Pontos Corridos",
    PONTOS_CORRIDOS: "Pontos Corridos",
    SWISS: "Sistema Suíço",
    SISTEMA_SUICO: "Sistema Suíço",
  };

  if (map[key]) return map[key];

  // Fallback para formatos combinados ou descritivos já em PT-BR
  if (key.includes("GROUP") && (key.includes("KNOCK") || key.includes("ELIM"))) {
    return "Fase de Grupos + Mata-Mata";
  }
  if (key.includes("DOUBLE") && key.includes("ELIM")) {
    return "Dupla Eliminação";
  }
  if (key.includes("KNOCK") || key.includes("ELIM")) {
    return "Mata-Mata";
  }
  if (key.includes("ROUND_ROBIN") || key.includes("LEAGUE")) {
    return "Pontos Corridos";
  }

  return titleFallback(format, "Mata-Mata");
}

export function formatSportName(sport?: string | null): string {
  const key = normalizeKey(sport);
  if (!key) return "Esporte";

  const map: Record<string, string> = {
    FUTSAL: "Futsal",
    DOMINO: "Dominó",
    DOMINOES: "Dominó",
    PING_PONG: "Ping-Pong",
    PINGPONG: "Ping-Pong",
    TABLE_TENNIS: "Ping-Pong",
    TENIS_DE_MESA: "Ping-Pong",
    VOLEI: "Vôlei",
    VOLLEYBALL: "Vôlei",
    VOLEIBOL: "Vôlei",
    BEACH_VOLLEY: "Vôlei de Areia",
    BEACH_VOLLEYBALL: "Vôlei de Areia",
    VOLEI_DE_AREIA: "Vôlei de Areia",
    BEACH_TENNIS: "Beach Tennis",
    FUTEVOLEI: "Futevôlei",
    FOOTVOLLEY: "Futevôlei",
    SOCIETY: "Futebol Society",
    SOCCER: "Futebol Society",
    FOOTBALL: "Futebol Society",
    FUTEBOL_SOCIETY: "Futebol Society",
    TENNIS: "Tênis",
    TENIS: "Tênis",
    SNOOKER: "Sinuca",
    POOL: "Sinuca",
    SINUCA: "Sinuca",
  };

  return map[key] || titleFallback(sport, "Esporte");
}

export function formatMatchPhase(phase?: string | null): string {
  const key = normalizeKey(phase);
  if (!key) return "Eliminatória";

  const map: Record<string, string> = {
    GROUP: "Fase de Grupos",
    GROUPS: "Fase de Grupos",
    GROUP_STAGE: "Fase de Grupos",
    GROUPS_STAGE: "Fase de Grupos",
    FASE_DE_GRUPOS: "Fase de Grupos",
    ROUND_OF_64: "32 avos de Final",
    ROUND_OF_32: "16 avos de Final",
    ROUND_OF_16: "Oitavas de Final",
    OITAVAS: "Oitavas de Final",
    OITAVAS_DE_FINAL: "Oitavas de Final",
    QUARTER_FINALS: "Quartas de Final",
    QUARTER_FINAL: "Quartas de Final",
    QUARTERFINALS: "Quartas de Final",
    QUARTERFINAL: "Quartas de Final",
    QUARTAS: "Quartas de Final",
    QUARTAS_DE_FINAL: "Quartas de Final",
    QF: "Quartas de Final",
    SEMI_FINALS: "Semifinal",
    SEMI_FINAL: "Semifinal",
    SEMIFINALS: "Semifinal",
    SEMIFINAL: "Semifinal",
    SF: "Semifinal",
    THIRD_PLACE: "Disputa de 3º Lugar",
    THIRD_PLACE_MATCH: "Disputa de 3º Lugar",
    TERCEIRO_LUGAR: "Disputa de 3º Lugar",
    DISPUTA_DE_3_LUGAR: "Disputa de 3º Lugar",
    FINAL: "Grande Final",
    GRANDE_FINAL: "Grande Final",
    WINNERS: "Chave Principal",
    WINNERS_BRACKET: "Chave Principal",
    LOSERS: "Repescagem",
    LOSERS_BRACKET: "Repescagem",
    KNOCKOUT: "Mata-Mata",
    PLAYOFFS: "Mata-Mata",
    FIRST_ROUND: "1ª Rodada",
    PRELIMINARY: "Fase Preliminar",
  };

  if (map[key]) return map[key];

  // Suporte a nomes de grupos tipo "GROUP_A" -> "Grupo A"
  const groupMatch = key.match(/^GROUP_([A-Z0-9]+)$/);
  if (groupMatch) return `Grupo ${groupMatch[1]}`;

  return titleFallback(phase, "Eliminatória");
}

export function formatMatchStatus(status?: string | null): string {
  const key = normalizeKey(status);
  if (!key) return "Programada";

  const map: Record<string, string> = {
    PENDING: "Programada",
    SCHEDULED: "Programada",
    AGENDADA: "Programada",
    PROGRAMADA: "Programada",
    LIVE: "Ao Vivo",
    IN_PROGRESS: "Ao Vivo",
    ONGOING: "Ao Vivo",
    EM_ANDAMENTO: "Ao Vivo",
    COMPLETED: "Encerrada",
    FINISHED: "Encerrada",
    FINALIZADA: "Encerrada",
    ENCERRADA: "Encerrada",
    CANCELLED: "Cancelada",
    CANCELED: "Cancelada",
    CANCELADA: "Cancelada",
    WO: "W.O.",
    WALKOVER: "W.O.",
    BYE: "Folga / Avanço Direto",
  };

  return map[key] || titleFallback(status, "Programada");
}

export function formatTournamentStatus(status?: string | null): string {
  const key = normalizeKey(status);
  if (!key) return "Inscrições Abertas";

  const map: Record<string, string> = {
    DRAFT: "Rascunho",
    RASCUNHO: "Rascunho",
    OPEN: "Inscrições Abertas",
    REGISTRATION_OPEN: "Inscrições Abertas",
    ABERTO: "Inscrições Abertas",
    ATIVO: "Inscrições Abertas",
    CLOSED: "Inscrições Encerradas",
    REGISTRATION_CLOSED: "Inscrições Encerradas",
    FECHADO: "Inscrições Encerradas",
    IN_PROGRESS: "Em Andamento",
    ONGOING: "Em Andamento",
    LIVE: "Em Andamento",
    EM_ANDAMENTO: "Em Andamento",
    COMPLETED: "Finalizado",
    FINISHED: "Finalizado",
    FINALIZADO: "Finalizado",
    CANCELLED: "Cancelado",
    CANCELED: "Cancelado",
    CANCELADO: "Cancelado",
  };

  return map[key] || titleFallback(status, "Inscrições Abertas");
}

export function formatPaymentStatus(status?: string | null): string {
  const key = normalizeKey(status);
  if (!key) return "Pendente";

  const map: Record<string, string> = {
    PENDING: "Pendente",
    PENDENTE: "Pendente",
    AWAITING_PAYMENT: "Aguardando Pix",
    AWAITING_PIX: "Aguardando Pix",
    WAITING_PIX: "Aguardando Pix",
    AGUARDANDO_PIX: "Aguardando Pix",
    WAITING_APPROVAL: "Em Análise",
    AWAITING_APPROVAL: "Em Análise",
    IN_REVIEW: "Em Análise",
    EM_ANALISE: "Em Análise",
    PAID: "Pago",
    APPROVED: "Pago",
    CONFIRMED: "Pago",
    PAGO: "Pago",
    CONFIRMADO: "Pago",
    APROVADO: "Pago",
    REJECTED: "Recusado",
    RECUSADO: "Recusado",
    CANCELLED: "Cancelado",
    CANCELED: "Cancelado",
    CANCELADO: "Cancelado",
    FREE: "Gratuito",
    GRATUITO: "Gratuito",
  };

  return map[key] || titleFallback(status, "Pendente");
}

export function formatCategoryOrModalityType(value?: string | null): string {
  const key = normalizeKey(value);
  if (!key) return "Livre";

  const map: Record<string, string> = {
    SINGLE: "Individual",
    SINGLES: "Individual",
    INDIVIDUAL: "Individual",
    SOLO: "Individual",
    DOUBLE: "Duplas",
    DOUBLES: "Duplas",
    DUPLA: "Duplas",
    DUPLAS: "Duplas",
    TEAM: "Equipes",
    TEAMS: "Equipes",
    EQUIPE: "Equipes",
    EQUIPES: "Equipes",
    MALE: "Masculino",
    MASCULINO: "Masculino",
    FEMALE: "Feminino",
    FEMININO: "Feminino",
    MIXED: "Misto",
    MISTO: "Misto",
    OPEN: "Livre",
    FREE: "Livre",
    LIVRE: "Livre",
    ALL: "Todos os Níveis",
    BEGINNER: "Iniciante",
    INTERMEDIATE: "Intermediário",
    ADVANCED: "Avançado",
  };

  return map[key] || titleFallback(value, "Livre");
}
