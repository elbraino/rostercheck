export type ContactInput = {
  /** Client-side row id, echoed back */
  ref: string;
  name: string;
  birthYear?: number | null;
  nationality?: string | null;
  club?: string | null;
  /** Raw label(s) as saved in the phone, used for role and club hints */
  label?: string | null;
  role?: ContactRole | null;
  phones?: string[];
  emails?: string[];
  /** Set by the back office to resolve homonyms */
  pinWikidataId?: string | null;
  pinApiFootballId?: number | null;
  /** Wikidata people the team said are NOT this contact */
  excludeQids?: string[];
  /** API-Football profile matched on the previous run: reused to skip the name search (1 call saved per refresh). */
  knownAf?: AfSnapshot | null;
};

/** The API-Football profile fields a status refresh needs, stored with the result. */
export type AfSnapshot = { id: number; name: string; firstname: string | null; lastname: string | null; birth: { date: string | null; country: string | null }; nationality: string | null; photo: string | null; position?: string | null };

export type NationalTeam = { country: string; senior: boolean; source: "api-football" | "wikidata" };

export type Category =
  | "tm_profile" // person identified, Transfermarkt profile exists
  | "to_verify" // a profile matches but evidence is weak or the contact's role conflicts
  | "ambiguous" // several people share the name
  | "player_no_tm" // player known to API-Football only
  | "not_found"; // no Transfermarkt profile found

/** What the Transfermarkt/Wikidata profile says the person is today */
export type Profile = "player" | "coach" | "official" | "ex_player" | "deceased" | "unknown";

/** Role read from how the contact is saved in the phone */
export type ContactRole = "player" | "agent" | "coach" | "director" | "scout" | "staff" | "club" | "other" | "unknown";

export type Candidate = {
  name: string;
  birthDate?: string | null;
  nationality?: string | null;
  club?: string | null;
  transfermarktUrl?: string | null;
  altProfile?: { source: string; url: string } | null;
  wikidataId?: string | null;
  apiFootballId?: number | null;
  score: number;
};

export type ContactResult = {
  ref: string;
  name: string;
  category: Category;
  profile?: Profile | null;
  statusText?: string | null;
  matchedName?: string | null;
  confidence: number;
  confidenceLabel?: string | null;
  transfermarktUrl?: string | null;
  transfermarktUrl2?: string | null;
  transfermarktId?: string | null;
  /** Best other profile when there is no Transfermarkt page (FBref, Soccerway, WorldFootball, Wikipedia). */
  altProfile?: { source: string; url: string } | null;
  wikidataId?: string | null;
  apiFootballId?: number | null;
  afProfile?: AfSnapshot | null;
  /** When the API-Football step last ran to completion (matched or not). */
  afCheckedAt?: string | null;
  birthDate?: string | null;
  age?: number | null;
  nationality?: string | null;
  /** National team he plays or played for (latest senior side, else latest youth side). */
  nationalTeam?: NationalTeam | null;
  position?: string | null;
  positionGroup?: "GK" | "DF" | "MF" | "FW" | null;
  clubCountry?: string | null;
  league?: string | null;
  currentClub?: string | null;
  since?: string | null;
  lastTransfer?: { date: string; from: string | null; to: string | null; type: string | null } | null;
  injured?: boolean | null;
  photo?: string | null;
  sources: string[];
  statusCheckedAt: string;
  candidates?: Candidate[];
  note?: string | null;
};

export type AgentPlan = {
  plan: "trial" | "quota" | "full" | "team";
  visible: number; // contacts the agent can see
  total: number;
  fullUntil?: string | null;
};

export type AgentContactView = {
  id: string;
  org?: import("./clubs").Org | null;
  news?: import("./news").NewsItem[] | null;
  name: string;
  role?: ContactRole | null;
  label?: string | null;
  phones?: string[];
  emails?: string[];
  locked: boolean;
  result?: ContactResult | null;
  enrichment?: Enrichment | null;
  representation?: Representation | null;
  verified?: { ok: boolean; qid: string | null; by: string | null; at: string } | null;
  /** Masked numbers / e-mails; the real ones are fetched one contact at a time. */
  masked?: { phones: string[]; emails: string[] } | null;
};

/** Who represents a player, from public sources (Transfermarkt, agency site). Business contacts only. */
export type Representation = {
  agent: string | null;
  agency: string | null;
  website: string | null;
  officePhone: string | null;
  businessEmail: string | null;
  fifaLicensed: boolean | null;
  sources: string[];
  asOf: string | null;
  checkedAt: string;
  origin: "web" | "admin" | "user";
};

/** Web-search (AI) identity check saved by the admin: shown alongside, never replaces, the sourced status. */
export type Enrichment = {
  matchedName: string | null;
  role: string | null;
  currentClub: string | null;
  transfermarktUrl: string | null;
  confidence: string;
  notes: string | null;
  sources: string[];
  checkedAt: string;
};

export type AgentView = {
  agent: { name: string };
  plan: AgentPlan;
  contacts: AgentContactView[];
  salesContact: string | null;
};
