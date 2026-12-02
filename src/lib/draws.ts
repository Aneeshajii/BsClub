export interface DrawTeam {
  id: number;
  registrationId: string;
  player1: string;
  player2: string;
  label: string;
  category: string;
  level: string;
  rankScore: number;
}

export interface PoolMatch {
  matchNo: number;
  round: number;
  poolName: string;
  teamA: DrawTeam;
  teamB: DrawTeam;
}

export interface PoolGroup {
  name: string;
  teams: DrawTeam[];
  matches: PoolMatch[];
}

export type BracketSlot =
  | { type: 'TEAM'; team: DrawTeam }
  | { type: 'PLACEHOLDER'; text: string }
  | { type: 'BYE' };

export interface KnockoutMatch {
  matchNo: number;
  roundIndex: number;
  roundName: string;
  slotIndex: number;
  teamA: BracketSlot;
  teamB: BracketSlot;
  isByeMatch: boolean;
}

export type DrawFormat = 'POOLS_AND_KNOCKOUT' | 'POOLS' | 'KNOCKOUT';

export interface DrawResult {
  title: string;
  format: DrawFormat;
  generatedAt: string;
  teamsCount: number;
  pools: PoolGroup[];
  knockoutRounds: KnockoutMatch[][];
}

function levelToScore(level?: string | null): number {
  const normalized = (level || '').trim().toLowerCase();
  if (normalized === 'advanced') return 3;
  if (normalized === 'intermediate') return 2;
  if (normalized === 'beginner') return 1;
  return 1.5;
}

function formatTeamLabel(p1: string, p2?: string | null): string {
  const cleanP1 = (p1 || 'Player 1').trim();
  const cleanP2 = (p2 || '').trim();
  return cleanP2 ? `${cleanP1} & ${cleanP2}` : cleanP1;
}

function formatCombinedLevel(l1?: string | null, l2?: string | null): string {
  const a = (l1 || '').trim();
  const b = (l2 || '').trim();
  if (a && b && a !== b) return `${a} / ${b}`;
  return a || b || '-';
}

export function extractTeamsFromRegistrations(
  registrations: any[],
  categoryFilter?: string
): DrawTeam[] {
  let filtered = registrations;
  const isMixedFilter = categoryFilter === 'Mixed Doubles';

  if (categoryFilter && categoryFilter !== 'ALL') {
    if (isMixedFilter) {
      filtered = registrations.filter(
        (r) => r.tournamentCategory === 'Mixed Doubles' || r.playingMixedDoubles
      );
    } else {
      filtered = registrations.filter((r) => r.tournamentCategory === categoryFilter);
    }
  }

  return filtered.map((reg) => {
    const useMixedDetails =
      isMixedFilter && reg.playingMixedDoubles && reg.tournamentCategory !== 'Mixed Doubles';

    const p2Name = useMixedDetails ? reg.mixedPartnerName : reg.partnerName;
    const p2Level = useMixedDetails ? reg.mixedPartnerLevel : reg.partnerLevel;
    const category = isMixedFilter ? 'Mixed Doubles' : reg.tournamentCategory || 'Doubles';
    const rankScore = (levelToScore(reg.level) + levelToScore(p2Level)) / 2;

    return {
      id: reg.id,
      registrationId: reg.registrationId || `T${reg.id}`,
      player1: (reg.name || '').trim(),
      player2: (p2Name || '').trim(),
      label: formatTeamLabel(reg.name, p2Name),
      category,
      level: formatCombinedLevel(reg.level, p2Level),
      rankScore,
    };
  });
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function getPoolLetter(index: number): string {
  if (index < 26) {
    return `Pool ${String.fromCharCode(65 + index)}`;
  }
  return `Pool ${index + 1}`;
}

export function getRecommendedPoolCount(teamsCount: number): number {
  if (teamsCount < 6) return 1;
  if (teamsCount <= 10) return 2;
  if (teamsCount <= 14) return 3;
  if (teamsCount <= 20) return 4;
  if (teamsCount <= 30) return 6;
  return 8;
}

function generateRoundRobinMatches(
  poolName: string,
  teams: DrawTeam[],
  startingMatchNo: number
): { matches: PoolMatch[]; nextMatchNo: number } {
  const matches: PoolMatch[] = [];
  let matchNo = startingMatchNo;

  if (teams.length < 2) {
    return { matches, nextMatchNo: matchNo };
  }

  const list: (DrawTeam | null)[] = [...teams];
  if (list.length % 2 === 1) {
    list.push(null); // bye slot for odd pool size
  }

  const n = list.length;
  const numRounds = n - 1;
  const half = n / 2;

  const rotating = list.slice(1);

  for (let r = 0; r < numRounds; r++) {
    const roundOrder = [list[0], ...rotating];
    for (let i = 0; i < half; i++) {
      const tA = roundOrder[i];
      const tB = roundOrder[n - 1 - i];
      if (tA && tB) {
        matches.push({
          matchNo: matchNo++,
          round: r + 1,
          poolName,
          teamA: tA,
          teamB: tB,
        });
      }
    }
    // Rotate clockwise
    const last = rotating.pop()!;
    rotating.unshift(last);
  }

  return { matches, nextMatchNo: matchNo };
}

function getStandardSeedOrder(size: number): number[] {
  let seeds = [1, 2];
  while (seeds.length < size) {
    const nextSize = seeds.length * 2;
    const expanded: number[] = [];
    for (const s of seeds) {
      expanded.push(s);
      expanded.push(nextSize + 1 - s);
    }
    seeds = expanded;
  }
  return seeds;
}

function getRoundName(matchesInRound: number): string {
  if (matchesInRound === 1) return 'Final';
  if (matchesInRound === 2) return 'Semifinals';
  if (matchesInRound === 4) return 'Quarterfinals';
  return `Round of ${matchesInRound * 2}`;
}

export function formatSlotText(slot: BracketSlot): string {
  if (slot.type === 'BYE') return 'BYE';
  if (slot.type === 'PLACEHOLDER') return slot.text;
  return slot.team.label;
}

function buildKnockoutBracket(
  entries: BracketSlot[],
  startingMatchNo: number
): KnockoutMatch[][] {
  if (entries.length < 2) return [];

  const bracketSize = Math.pow(2, Math.ceil(Math.log2(entries.length)));
  const seedOrder = getStandardSeedOrder(bracketSize);

  // Place entries into standard seed slots; unfilled seed positions become BYEs
  const firstRoundSlots: BracketSlot[] = seedOrder.map((seedNum) => {
    if (seedNum <= entries.length) {
      return entries[seedNum - 1];
    }
    return { type: 'BYE' };
  });

  const rounds: KnockoutMatch[][] = [];
  let matchNo = startingMatchNo;

  // Round 1
  const round1Count = bracketSize / 2;
  const round1Name = getRoundName(round1Count);
  const round1: KnockoutMatch[] = [];
  const advancingToNext: BracketSlot[] = [];

  for (let i = 0; i < round1Count; i++) {
    const teamA = firstRoundSlots[i * 2];
    const teamB = firstRoundSlots[i * 2 + 1];
    const isByeMatch = teamA.type === 'BYE' || teamB.type === 'BYE';

    const match: KnockoutMatch = {
      matchNo: isByeMatch ? 0 : matchNo++,
      roundIndex: 0,
      roundName: round1Name,
      slotIndex: i,
      teamA,
      teamB,
      isByeMatch,
    };
    round1.push(match);

    if (teamA.type === 'BYE' && teamB.type !== 'BYE') {
      advancingToNext.push(teamB);
    } else if (teamB.type === 'BYE' && teamA.type !== 'BYE') {
      advancingToNext.push(teamA);
    } else if (teamA.type === 'BYE' && teamB.type === 'BYE') {
      advancingToNext.push({ type: 'BYE' });
    } else {
      advancingToNext.push({ type: 'PLACEHOLDER', text: `Winner of M${match.matchNo}` });
    }
  }

  rounds.push(round1);

  // Subsequent rounds
  let currentSlots = advancingToNext;
  let roundIdx = 1;
  while (currentSlots.length >= 2) {
    const matchesInRound = currentSlots.length / 2;
    const roundName = getRoundName(matchesInRound);
    const roundMatches: KnockoutMatch[] = [];
    const nextSlots: BracketSlot[] = [];

    for (let i = 0; i < matchesInRound; i++) {
      const teamA = currentSlots[i * 2];
      const teamB = currentSlots[i * 2 + 1];
      const mNo = matchNo++;
      roundMatches.push({
        matchNo: mNo,
        roundIndex: roundIdx,
        roundName,
        slotIndex: i,
        teamA,
        teamB,
        isByeMatch: false,
      });
      nextSlots.push({ type: 'PLACEHOLDER', text: `Winner of M${mNo}` });
    }

    rounds.push(roundMatches);
    currentSlots = nextSlots;
    roundIdx++;
  }

  return rounds;
}

function buildCrossPoolQualifiers(
  pools: PoolGroup[],
  qualifiersPerPool: 1 | 2
): BracketSlot[] {
  const numPools = pools.length;
  if (numPools === 0) return [];

  if (qualifiersPerPool === 1 || numPools === 1) {
    const slots: BracketSlot[] = [];
    if (numPools === 1) {
      const count = Math.min(pools[0].teams.length, 4);
      for (let pos = 1; pos <= count; pos++) {
        slots.push({ type: 'PLACEHOLDER', text: `${pools[0].name} #${pos}` });
      }
      return slots;
    }
    for (let i = 0; i < numPools; i++) {
      slots.push({ type: 'PLACEHOLDER', text: `${pools[i].name} #1` });
    }
    return slots;
  }

  // qualifiersPerPool === 2 with multiple pools:
  // Order seeds so Pool winners are top seeds and paired against opposite-pool runners-up
  const winners: BracketSlot[] = pools.map((p) => ({
    type: 'PLACEHOLDER',
    text: `${p.name} #1`,
  }));

  // Reverse/shift runners-up so Pool A #1 never faces Pool A #2 in Round 1
  const runnersUp: BracketSlot[] = pools.map((_, idx) => {
    const oppositeIdx = (idx + Math.ceil(numPools / 2)) % numPools;
    return {
      type: 'PLACEHOLDER',
      text: `${pools[oppositeIdx].name} #2`,
    };
  });

  // Interleave in pairs for standard seed ordering (top half winners, bottom half runners-up)
  return [...winners, ...runnersUp.reverse()];
}

export function generateBadmintonDraw(options: {
  title: string;
  teams: DrawTeam[];
  format: DrawFormat;
  poolCount: number;
  qualifiersPerPool: 1 | 2;
  balanceByLevel: boolean;
}): DrawResult {
  const { title, teams, format, qualifiersPerPool, balanceByLevel } = options;
  const generatedAt = new Date().toLocaleString();

  // Shuffle teams first (and optionally sort by level for balanced snake seeding)
  let orderedTeams = shuffleArray(teams);
  if (balanceByLevel) {
    orderedTeams = [...orderedTeams].sort((a, b) => b.rankScore - a.rankScore);
  }

  if (format === 'KNOCKOUT') {
    const entries: BracketSlot[] = orderedTeams.map((team) => ({ type: 'TEAM', team }));
    const knockoutRounds = buildKnockoutBracket(entries, 1);
    return {
      title,
      format,
      generatedAt,
      teamsCount: teams.length,
      pools: [],
      knockoutRounds,
    };
  }

  // POOLS or POOLS_AND_KNOCKOUT
  const safePoolCount = Math.max(1, Math.min(options.poolCount, Math.max(1, Math.floor(teams.length / 2))));
  const buckets: DrawTeam[][] = Array.from({ length: safePoolCount }, () => []);

  orderedTeams.forEach((team, idx) => {
    const row = Math.floor(idx / safePoolCount);
    const col = idx % safePoolCount;
    // Snake distribution when balancing by level: 0,1,2,3 -> 3,2,1,0
    const poolIdx = balanceByLevel && row % 2 === 1 ? safePoolCount - 1 - col : col;
    buckets[poolIdx].push(team);
  });

  let nextMatchNo = 1;
  const pools: PoolGroup[] = buckets.map((poolTeams, idx) => {
    const name = getPoolLetter(idx);
    const { matches, nextMatchNo: updatedMatchNo } = generateRoundRobinMatches(
      name,
      poolTeams,
      nextMatchNo
    );
    nextMatchNo = updatedMatchNo;
    return {
      name,
      teams: poolTeams,
      matches,
    };
  });

  let knockoutRounds: KnockoutMatch[][] = [];
  if (format === 'POOLS_AND_KNOCKOUT') {
    const qualifiers = buildCrossPoolQualifiers(pools, qualifiersPerPool);
    knockoutRounds = buildKnockoutBracket(qualifiers, nextMatchNo);
  }

  return {
    title,
    format,
    generatedAt,
    teamsCount: teams.length,
    pools,
    knockoutRounds,
  };
}
