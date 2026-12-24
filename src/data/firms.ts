// The banks the application tracker lists, in four tiers, names only, each tier ranked by standing
// for investment banking recruiting, the strongest first: the order the tracker shows them in.
// Bulge Bracket, Elite Boutique and Middle Market follow Trackr's US finance tracker
// (the-trackr.com, Summer Analyst 2028), which files every other investment bank under Middle
// Market; Wall Street Prep's own lists (wallstreetprep.com/knowledge) and Mergers & Inquisitions'
// tiers settled the edge cases. The owner's calls win over all of them: Raine Group and LionTree
// are elite boutiques, Ardea Partners, Rothschild & Co and FT Partners are not, Jefferies leads
// Middle Market, and Regionals (the investment banks of regional commercial banks and smaller
// regional firms) is a tier Trackr lacks. KeyBanc Capital Markets stays Middle Market, where Wall
// Street Prep lists it, and foreign universal banks sit there too, as on Trackr. Left out: firms
// since merged away (Credit Suisse, Greenhill, Cowen). A listed name is never renamed: saved
// applications refer to it.
export const FIRM_GROUPS = [
  {
    id: 'bulge-bracket',
    label: 'Bulge Bracket',
    firms: [
      'Goldman Sachs',
      'Morgan Stanley',
      'J.P. Morgan',
      'Bank of America',
      'Citi',
      'Barclays',
      'Deutsche Bank',
      'UBS',
    ],
  },
  {
    id: 'elite-boutique',
    label: 'Elite Boutique',
    firms: [
      'Centerview Partners',
      'Evercore',
      'PJT Partners',
      'Qatalyst Partners',
      'Lazard',
      'Moelis & Company',
      'Perella Weinberg Partners',
      'LionTree',
      'Raine Group',
      'M. Klein and Company',
    ],
  },
  {
    id: 'middle-market',
    label: 'Middle Market',
    firms: [
      'Jefferies',
      'Rothschild & Co',
      'Houlihan Lokey',
      'Wells Fargo',
      'RBC Capital Markets',
      'Guggenheim Securities',
      'Allen & Company',
      'William Blair',
      'Harris Williams',
      'Ardea Partners',
      'Solomon Partners',
      'Lincoln International',
      'Baird',
      'Piper Sandler',
      'FT Partners',
      'Ducera Partners',
      'Leerink Partners',
      'Union Square Advisors',
      'Mizuho',
      'BMO Capital Markets',
      'Nomura',
      'SMBC',
      'MUFG',
      'KeyBanc Capital Markets',
      'Stifel',
      'Raymond James',
      'Cantor Fitzgerald',
      'Macquarie',
      'TD Securities',
      'Eastdil Secured',
      'Stephens',
      'Needham & Company',
      'Oppenheimer & Co.',
      'Canaccord Genuity',
      'CIBC Capital Markets',
      'Scotiabank',
      'HSBC',
      'BNP Paribas',
      'Société Générale',
      'Crédit Agricole CIB',
      'Natixis',
      'Santander',
      'ING',
      'Stout',
    ],
  },
  {
    id: 'regional',
    label: 'Regionals',
    firms: [
      'Truist Securities',
      'PNC Capital Markets',
      'Citizens',
      'Fifth Third Securities',
      'Huntington Capital Markets',
      'Regions Securities',
      'Capital One',
      'D.A. Davidson',
      'Brown Gibbons Lang & Company',
      'B. Riley Securities',
      'Mesirow',
      'Texas Capital',
      'Ziegler',
      'Wedbush Securities',
    ],
  },
] as const

export type FirmGroupId = (typeof FIRM_GROUPS)[number]['id']

// A firm's name as typed and as listed match when only case, spacing and punctuation differ
// ("JP Morgan" is J.P. Morgan, "Moelis and Company" is Moelis & Company).
export const firmKey = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '')

const GROUP_OF = new Map(
  FIRM_GROUPS.flatMap((g) => g.firms.map((f) => [firmKey(f), { group: g.id, name: f }] as const)),
)
// The listed firm a name is, or null for one of the student's own.
export const listedFirm = (name: string) => GROUP_OF.get(firmKey(name)) ?? null
