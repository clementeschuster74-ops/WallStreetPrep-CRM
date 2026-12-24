// The Applications tracker is for programs in the United States (another tracker will cover the
// UK). A feed posting's location reads in many shapes ("New York, NY", "WI-Milwaukee", "London,
// UK", "Chiyoda-ku Tokyo Japan", "2 Locations"); each place in it (split at ";" or "|") is in the
// US, outside it, or unknown. A country or region outside the US settles a place first, so
// "Birmingham, UK" isn't Alabama, as does a city abroad with a country code a state shares
// ("Frankfurt, DE"); then a US state, code or city; then a city abroad.

const STATES =
  'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming|District of Columbia'
const CODES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC'
const US_CITIES =
  'NYC|Manhattan|San Francisco|Los Angeles|Century City|Santa Monica|El Segundo|Newport Beach|Irvine|San Diego|Menlo Park|Palo Alto|San Jose|Chicago|Boston|Houston|Dallas|Fort Worth|Austin|San Antonio|Atlanta|Miami|West Palm Beach|Palm Beach|Tampa|Orlando|Jacksonville|Charlotte|Raleigh|Nashville|Memphis|Denver|Minneapolis|Philadelphia|Pittsburgh|Seattle|Bellevue|Portland|Salt Lake City|Phoenix|Scottsdale|St\\.? Louis|Kansas City|Milwaukee|Cleveland|Columbus|Cincinnati|Detroit|Baltimore|Richmond|Louisville|Indianapolis|Omaha|Des Moines|Tulsa|Oklahoma City|New Orleans|Little Rock|Greenwich|Stamford|Westport|Hartford|Jersey City|Princeton|Short Hills|Morristown|Wilmington|Providence|Buffalo|Albany'
// Outside the US for certain: countries, regions and the codes feeds use for them
const ABROAD =
  'United Kingdom|U\\.?K\\.?|England|Scotland|Wales|Ireland|France|Germany|Italy|Spain|Portugal|Netherlands|Belgium|Luxembourg|Switzerland|Austria|Sweden|Norway|Denmark|Finland|Poland|Czech(?:ia| Republic)?|Hungary|Romania|Greece|Monaco|Israel|India|China|Hong Kong|Japan|Singapore|Australia|New Zealand|Korea|Taiwan|Malaysia|Indonesia|Philippines|Thailand|Vietnam|United Arab Emirates|UAE|Saudi Arabia|Qatar|Kuwait|Bahrain|Egypt|South Africa|Nigeria|Kenya|Brazil|Mexico|Argentina|Chile|Colombia|Peru|Canada|Bermuda|Cayman Islands|EMEA|APAC|EUR|Europe|Asia|LATAM|Middle East'
// Cities abroad that feeds name alone ("London", "Tokyo", "Mumbai")
const CITIES_ABROAD =
  'London|Paris|Frankfurt|Munich|Berlin|Hamburg|Madrid|Barcelona|Milan|Rome|Amsterdam|Zurich|Geneva|Dublin|Edinburgh|Glasgow|Manchester|Stockholm|Oslo|Copenhagen|Helsinki|Brussels|Vienna|Warsaw|Lisbon|Athens|Prague|Mumbai|Bangalore|Bengaluru|Delhi|Gurgaon|Gurugram|Pune|Hyderabad|Chennai|Shanghai|Beijing|Shenzhen|Tokyo|Chiyoda|Osaka|Seoul|Sydney|Melbourne|Dubai|Abu Dhabi|Riyadh|Doha|Toronto|Montreal|Vancouver|Calgary|S[aã]o Paulo|Tel Aviv|Johannesburg'

const word = (alternatives: string) => new RegExp(`\\b(?:${alternatives})\\b`, 'i')
const ABROAD_RE = word(ABROAD)
const CITIES_ABROAD_RE = word(CITIES_ABROAD)
const US_RE = word(`United States|USA|${STATES}|${US_CITIES}`)
// "US" and state codes only in capitals, after a comma or space ("New York, NY") or before a dash
// (Baird's "WI-Milwaukee"; "IN-Evansville" is Indiana), so "in" or "us" in a title isn't a place
const US_CODES = new RegExp(`\\bUS\\b|(?:,\\s*|\\s)(?:${CODES})\\b|^(?:${CODES})-`)

// Country codes that are also state codes, after a city abroad: "Frankfurt, DE" (not Delaware),
// "Mumbai, IN", "Toronto, CA", "Tel Aviv, IL"
const SHARED_CODES = /(?:,\s*|\s)(?:DE|IN|CA|IL)\b/
// Cities abroad with a US namesake in those states ("Dublin, CA", "Paris, IL"): the code is the state
const NAMESAKES = word('Dublin|Paris|Vienna|Milan|Rome|Athens|Manchester|London|Berlin|Hamburg')

function place(text: string): 'us' | 'abroad' | 'unknown' {
  if (ABROAD_RE.test(text.replace(/\bNew Mexico\b/gi, ''))) return 'abroad'
  if (
    CITIES_ABROAD_RE.test(text) &&
    SHARED_CODES.test(text) &&
    !NAMESAKES.test(text) &&
    !US_RE.test(text)
  )
    return 'abroad'
  if (US_CODES.test(text) || US_RE.test(text)) return 'us'
  return CITIES_ABROAD_RE.test(text) ? 'abroad' : 'unknown'
}

// The posting's US places, as the tracker shows them, or null when it isn't in the US: no US place
// in its location, and a place abroad there or (with no location to go by) in its title.
export function usLocation(location: string, title: string): string | null {
  const places = location
    .split(/[;|]/)
    .map((p) => p.trim())
    .filter(Boolean)
  const kinds = places.map(place)
  const here = places.filter((_, i) => kinds[i] === 'us')
  if (here.length) return here.join('; ')
  if (kinds.includes('abroad')) return null
  return place(title) === 'abroad' ? null : location.trim()
}
