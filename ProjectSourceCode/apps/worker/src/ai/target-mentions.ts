import { CLASSIC_PROVINCES, type ProvinceCode } from '@diplomacy/game-types';

// Codes that are everyday words or slang ("war", "mid", "bot", "pie"). They count only by name,
// so ordinary chat isn't taken for a plan.
const WORD_CODES: ReadonlySet<string> = new Set([
  'arm',
  'bar',
  'bla',
  'bot',
  'bud',
  'bur',
  'con',
  'den',
  'fin',
  'gal',
  'gas',
  'hel',
  'hol',
  'ion',
  'mar',
  'mid',
  'nap',
  'nth',
  'par',
  'pic',
  'pie',
  'por',
  'rum',
  'ska',
  'spa',
  'tun',
  'vie',
  'war',
  'wes',
]);

// Other ways players name a province: demonyms that don't start with its name, short forms and
// spellings.
const ALIASES: Partial<Record<ProvinceCode, readonly string[]>> = {
  adr: ['Adriatic'],
  aeg: ['Aegean'],
  bal: ['Baltic'],
  bar: ['Barents'],
  bel: ['Belgian'],
  bot: ['Bothnia'],
  bur: ['Burgundian'],
  con: ['Istanbul'],
  den: ['Danish', 'Dane', 'Danes'],
  eas: ['Eastern Med', 'East Med'],
  eng: ['Channel'],
  fin: ['Finnish', 'Finn', 'Finns'],
  gas: ['Gascon'],
  gol: ['Lyon', 'Lyons'],
  gre: ['Greek', 'Greeks'],
  hel: ['Heligoland', 'Helgoland'],
  hol: ['Dutch', 'Netherlands'],
  ion: ['Ionian'],
  lvp: ['Liverpudlian'],
  mar: ['Marseille'],
  mid: ['MAO', 'Mid Atlantic', 'Mid-Atlantic'],
  mos: ['Muscovite', 'Muscovy'],
  nap: ['Neapolitan'],
  nat: ['NAO', 'North Atlantic'],
  nwy: ['Norwegian'],
  pic: ['Picard'],
  por: ['Portuguese'],
  rom: ['Roman', 'Romans'],
  rum: ['Romania', 'Romanian'],
  sev: ['Sebastopol'],
  spa: ['Spanish', 'Spaniard'],
  stp: ['St Petersburg', 'Saint Petersburg', 'Petersburg', 'St Pete'],
  swe: ['Swedish', 'Swede', 'Swedes'],
  tri: ['Triestine'],
  tus: ['Tuscan'],
  tyr: ['Tyrol', 'Tyrolean', 'Tyrolian'],
  tys: ['Tyrrhenian'],
  ukr: ['Ukrainian'],
  ven: ['Venetian'],
  vie: ['Viennese'],
  wal: ['Welsh'],
  wes: ['Western Med', 'West Med'],
  yor: ['York'],
};

// Endings that keep a name the same place: "Greece's", "Albanian", "Londoners".
const ENDINGS = "(?:'s|s|n|ns|an|ans|ian|ians|ese|er|ers)?";

/**
 * A pattern for any mention of the given provinces: a code as a whole word unless it is an
 * everyday word, or a name or alias as a whole word with a common ending. Built once per turn from
 * a handful of provinces, and every part is a plain alternation, so matching stays linear.
 */
export function targetMentions(provinces: readonly ProvinceCode[]): RegExp | null {
  if (provinces.length === 0) {
    return null;
  }
  const codes = provinces.filter((code) => !WORD_CODES.has(code));
  const names = provinces
    .flatMap((code) => [CLASSIC_PROVINCES[code].name, ...(ALIASES[code] ?? [])])
    .map((name) => escapeRegExp(name).replace(/ /g, '\\s+').replace(/\\\./g, '\\.?'));
  const alternatives = [
    ...(codes.length > 0 ? [`(?:${codes.join('|')})`] : []),
    `(?:${names.join('|')})${ENDINGS}`,
  ];
  // Letter and number boundaries rather than word boundaries, which count "_" as a letter, so
  // "_Tyrolia_" is still a mention.
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}])`, 'iu');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
