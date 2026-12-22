export type PollStatus = "active" | "closed";
export type QuestionStatus = "prepared" | "active" | "ended";
/** "live" = živé hlasování s moderátorem, "self_service" = veřejná anketa (jedna otázka, hlasuje se hned). */
export type PollMode = "live" | "self_service";
/**
 * Typ slajdu prezentace. Historická data jsou vždy "question". Jen otázka
 * má odpovědi a hlasy; ostatní slajdy zůstávají ve stavu "prepared".
 */
export type SlideKind = "question" | "content" | "results" | "leaderboard";

/**
 * Způsob odpovídání na otázku (docs/typy-hlasovani.md). Historická data
 * jsou vždy "single". Správnou odpověď a body mohou mít všechny typy
 * kromě otevřené otázky, hvězdiček a škály (question-types/correct.ts).
 */
export type QuestionType = "single" | "multiple" | "open" | "ranking" | "rating" | "scale" | "pin_on_image" | "number";

/** Uložené nastavení typu — jen pole, která typ používá. Výchozí hodnoty: question-types/settings.ts. */
export type QuestionSettings = {
  /** multiple */
  minSelections?: number;
  /** multiple; null = bez omezení (všechny možnosti). */
  maxSelections?: number | null;
  /** open */
  maxLength?: number;
  /** scale */
  scaleMin?: number;
  scaleMax?: number;
  minLabel?: string;
  maxLabel?: string;
  /** pin_on_image */
  maxPoints?: number;
  /** number: povolené rozmezí odpovědi (celá čísla). */
  numberMin?: number;
  numberMax?: number;
};

/** Obdélník v obrázku: 0–1 vzhledem k šířce a výšce obrázku. */
export type CorrectArea = { x: number; y: number; width: number; height: number };

/**
 * Správná odpověď typů kromě „jedné možnosti“ (ta má correctOptionId):
 * více možností = pořadí (index) správných možností, seřazení = pořadí
 * zadané v editoru, bod v obrázku = obdélník, číslo = interval včetně mezí.
 */
export type CorrectAnswer = { optionIndexes: number[] } | { ranking: true } | { area: CorrectArea } | { min: number; max: number };

/** Bod v obrázku: 0–1 vzhledem k šířce a výšce samotného obrázku. */
export type PinPoint = { x: number; y: number };

/** Odpověď účastníka podle typu otázky (tvar API i stavu v prohlížeči). */
export type Answer = { optionId: number } | { optionIds: number[] } | { text: string } | { value: number } | { points: PinPoint[] };

export type RankingRow = {
  optionId: number;
  text: string;
  /** Soutěžní pořadí, shodné body = shodné umístění („1, 2, 2, 4“). */
  rank: number;
  tied: boolean;
  /** Součet bodů metodou Borda (1. místo N−1, poslední 0). */
  points: number;
  averagePlace: number | null;
  firstPlaces: number;
  /** Počet umístění na 1., 2., … N. místě. */
  placements: number[];
};

/** Vyhodnocení podle typu. Počet respondentů je vždy `totalVotes` otázky. */
export type QuestionResults =
  | { type: "single" | "multiple"; selections: number }
  | { type: "ranking"; rows: RankingRow[] }
  | { type: "rating" | "scale"; average: number | null; median: number | null; distribution: { value: number; count: number }[] }
  | { type: "open" }
  | { type: "pin_on_image"; totalPoints: number }
  | { type: "number"; average: number | null; median: number | null; bins: { from: number; to: number; count: number }[] };

export type QuestionImage = { url: string; width: number; height: number; alt: string | null };
export type QuestionLink = { url: string; label: string | null; showDuringVoting: boolean };

export type CreatePollOptionInput = { text: string };
/** `correctOptionIndex` = pořadí správné odpovědi v `options`, null = bez správné odpovědi. */
export type CreatePollQuestionInput = {
  /** Výchozí "question". */
  kind?: SlideKind;
  /** Otázka: text otázky; obsah: nadpis (může být prázdný); žebříček: vlastní nadpis. */
  text: string;
  options: CreatePollOptionInput[];
  link?: QuestionLink | null;
  correctOptionIndex?: number | null;
  /** Správná odpověď ostatních typů (null = bez správné odpovědi). */
  correctAnswer?: CorrectAnswer | null;
  /** Obsahový slajd: text (odstavce oddělené prázdným řádkem). */
  body?: string | null;
  /** Výsledkový slajd: index otázky ve stejném seznamu (musí být před ním). */
  resultsQuestionIndex?: number | null;
  /** Body za správnou odpověď (výchozí 1). */
  points?: number;
  /** Bonus +3/+2/+1 pro první tři správné odpovědi (výchozí false). */
  speedBonus?: boolean;
  /** Způsob odpovídání (výchozí "single"). */
  questionType?: QuestionType;
  settings?: QuestionSettings | null;
  /** „Zobrazovat čas“ v promítání (výchozí: otázka true, jinak false). */
  showTimer?: boolean;
  /** Obsahový slajd: text na střed (výchozí false = vlevo). */
  textCenter?: boolean;
};
export type CreatePollInput = {
  title?: string;
  email?: string;
  /** Jmenovitý režim (jen při vytvoření; výchozí false = anonymní). */
  requireParticipantName?: boolean;
  /** Výchozí "live"; "self_service" jen s jedinou otázkou. */
  mode?: PollMode;
  /** Jen anketa pro web: konec hlasování (null = do ručního ukončení). */
  closesAt?: Date | null;
  questions: CreatePollQuestionInput[];
};

export type CreatePollResult = { publicCode: string; moderatorToken: string; questionIds: number[] };

/** Uložení obsahu existujícího hlasování (editor) — celý požadovaný stav. */
export type UpdatePollOptionInput = { id?: number; text: string };
export type UpdatePollQuestionInput = {
  id?: number;
  kind?: SlideKind;
  text: string;
  options: UpdatePollOptionInput[];
  /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
  images: QuestionImage[];
  link: QuestionLink | null;
  correctOptionIndex: number | null;
  correctAnswer?: CorrectAnswer | null;
  body?: string | null;
  /** Index cílové otázky v `questions` téhož požadavku (ID nových otázek ještě neexistují). */
  resultsQuestionIndex?: number | null;
  points?: number;
  speedBonus?: boolean;
  showTimer?: boolean;
  textCenter?: boolean;
  questionType?: QuestionType;
  settings?: QuestionSettings | null;
};
/** Obrázek na pozadí promítání (bez popisu — je dekorativní). */
export type BackgroundImage = { url: string; width: number; height: number };

export type UpdatePollInput = {
  version: number;
  title?: string;
  /** undefined = beze změny (starší klient), null = odebrat. */
  backgroundImage?: BackgroundImage | null;
  questions: UpdatePollQuestionInput[];
};

/** Veřejný odkaz pro účastníky — bez příznaku showDuringVoting. */
export type PublicQuestionLink = { url: string; label: string | null };

/**
 * Veřejný (účastnický) pohled — NIKDY neobsahuje moderatorToken ani
 * připravené (nespuštěné) otázky. `activeQuestion` = otázka, na kterou
 * jde právě hlasovat; `closedQuestion` = moderátor otázku ukončil, ale
 * ještě nespustil další (fáze "vyhodnocení" — tady se odkrývá odkaz).
 */
export type PublicPollView = {
  title: string | null;
  pollStatus: PollStatus;
  mode: PollMode;
  /** Jen anketa pro web: ISO okamžik konce hlasování (null = bez data). */
  closesAt?: string | null;
  /** Jen příznak — jména účastníků veřejné API nikdy nevrací. */
  requireParticipantName: boolean;
  activeQuestion: {
    id: number;
    text: string;
    questionType: QuestionType;
    settings: QuestionSettings | null;
    /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
    images: QuestionImage[];
    /** Jen pokud ho moderátor povolil ukázat už během hlasování. */
    link: PublicQuestionLink | null;
    options: { id: number; text: string }[];
    /**
     * Kdy se otázka otevřela (null = veřejná anketa). Telefon podle změny
     * pozná nové spuštění téže otázky po „Znovu od začátku“ a zapomene
     * starou odpověď.
     */
    openedAt: string | null;
  } | null;
  closedQuestion: {
    id: number;
    text: string;
    /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
    images: QuestionImage[];
    link: PublicQuestionLink | null;
    options: { id: number; text: string }[];
    questionType: QuestionType;
    settings: QuestionSettings | null;
    /** Jen tady (otázka ukončená) — nikdy v `activeQuestion`. */
    correctOptionId: number | null;
    correctAnswer: CorrectAnswer | null;
  } | null;
  /**
   * Promítá se slajd, který není otázkou (obsah, výsledky, žebříček).
   * Účastník vidí jen stav „Prezentace pokračuje“, u výsledků navíc
   * vyhodnocení své odpovědi (`closedQuestion`). Obsah slajdu se neposílá.
   */
  slide: { kind: Exclude<SlideKind, "question"> } | null;
  /** Jen hlasovací semafor: běží? `runId` se mění s každým spuštěním (čisté reakce). */
  semaphore?: { running: boolean; runId: string | null } | null;
};

/** Řádek žebříčku. `tied` = sdílené umístění s jiným účastníkem. */
export type LeaderboardEntry = { rank: number; tied: boolean; label: string; points: number };
export type LeaderboardView = {
  entries: LeaderboardEntry[];
  /** Kolik bodovaných otázek před slajdem už bylo uzavřeno (započteno). */
  scoredQuestions: number;
  /** Kolik bodovaných otázek před slajdem je celkem (i neodehraných). */
  scoredQuestionsTotal: number;
  maxPoints: number;
};

export type ModeratorQuestionView = {
  id: number;
  kind: SlideKind;
  questionType: QuestionType;
  settings: QuestionSettings | null;
  results: QuestionResults;
  text: string;
  body: string | null;
  resultsQuestionId: number | null;
  points: number;
  speedBonus: boolean;
  showTimer: boolean;
  textCenter: boolean;
  /** Počítadlo času slajdu: uplynulé ms podle hodin serveru (null = nepočítá se), `running` = ještě běží. */
  timer: { elapsedMs: number; running: boolean } | null;
  /** Jen u uzavřené otázky s bonusem za rychlost: nejrychlejší správné odpovědi. */
  fastest: { label: string; bonus: number }[] | null;
  /** Jen u slajdu žebříčku. */
  leaderboard: LeaderboardView | null;
  position: number;
  status: QuestionStatus;
  /** Počet respondentů (jeden hlas = jeden účastník, u všech typů). */
  totalVotes: number;
  /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
  images: QuestionImage[];
  link: QuestionLink | null;
  options: { id: number; text: string; votes: number }[];
  correctOptionId: number | null;
  correctAnswer: CorrectAnswer | null;
  /** Kolik respondentů odpovědělo správně (null = otázka správnou odpověď nemá). */
  correctCount: number | null;
};

export type ModeratorPollView = {
  title: string | null;
  publicCode: string;
  requireParticipantName: boolean;
  mode: PollMode;
  pollStatus: PollStatus;
  /** Jen anketa pro web: ISO okamžik konce hlasování (null = bez data). */
  closesAt: string | null;
  activeQuestionId: number | null;
  /** Jen pro plátno; veřejný pohled ho neposílá. */
  backgroundImage: BackgroundImage | null;
  questions: ModeratorQuestionView[];
  totalVotes: number;
  uniqueParticipants: number;
  /** Jmenovité hlasování: kolik lidí zadalo jméno (null = anonymní hlasování). Jen počet, nikdy seznam. */
  registeredParticipants: number | null;
  /** Odeslání výsledků e-mailem (jen po ukončení, jen na adresu z vytvoření). */
  resultsEmail: { to: string | null; configured: boolean; lastSentAt: string | null; remaining: number };
};

/** Obsah pro editor (/m/<token>/upravit). `locked` = otázka už byla spuštěná nebo má hlasy. */
export type EditorQuestion = {
  id: number;
  kind: SlideKind;
  questionType: QuestionType;
  settings: QuestionSettings | null;
  text: string;
  body: string | null;
  resultsQuestionId: number | null;
  points: number;
  speedBonus: boolean;
  showTimer: boolean;
  textCenter: boolean;
  status: QuestionStatus;
  locked: boolean;
  voteCount: number;
  /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
  images: QuestionImage[];
  link: QuestionLink | null;
  options: { id: number; text: string }[];
  correctOptionId: number | null;
  correctAnswer: CorrectAnswer | null;
};

export type EditorContent = {
  publicCode: string;
  title: string | null;
  pollStatus: PollStatus;
  mode: PollMode;
  /** Žebříček ukazuje jména jen u jmenovitého hlasování. */
  requireParticipantName: boolean;
  version: number;
  backgroundImage: BackgroundImage | null;
  questions: EditorQuestion[];
};

/** Účastnický pohled na finální výsledky — jako ModeratorQuestionView,
 * ale navíc participantSelectedOptionId (a NIKDY participant ID cizích
 * lidí, e-mail moderátora nebo moderatorToken). */
export type FinalResultsQuestion = {
  id: number;
  questionType: QuestionType;
  settings: QuestionSettings | null;
  results: QuestionResults;
  /** Vlastní odpověď daného účastníka (null = nehlasoval). */
  participantAnswer: Answer | null;
  text: string;
  position: number;
  /** 0–3 obrázky slajdu (zobrazí se vedle sebe), první = hlavní. */
  images: QuestionImage[];
  link: PublicQuestionLink | null;
  options: { id: number; text: string; votes: number }[];
  correctOptionId: number | null;
  correctAnswer: CorrectAnswer | null;
  totalVotes: number;
  participantSelectedOptionId: number | null;
};

export type FinalResultsView = {
  title: string | null;
  pollStatus: PollStatus;
  mode: PollMode;
  /** Jen anketa pro web: ISO okamžik konce hlasování (null = bez data). */
  closesAt?: string | null;
  questions: FinalResultsQuestion[];
};

/** Řádek detailu odpovědí (jen moderátor). `label` = jméno, nebo „Anonymní účastník N“. */
export type QuestionResponseRow = { label: string; optionText: string; correct: boolean | null };

export type QuestionResponsesPage = {
  questionId: number;
  total: number;
  offset: number;
  rows: QuestionResponseRow[];
};

/** Otevřená odpověď ve výpisu. `label` jen pro moderátora jmenovitého hlasování, jinak null. */
export type OpenAnswerRow = { id: number; text: string; label: string | null };
export type OpenAnswersPage = { type: "open"; total: number; rows: OpenAnswerRow[]; nextCursor: number | null };
/** Všechny odevzdané body bez vazby na účastníky. */
export type PinAnswers = { type: "pin_on_image"; points: PinPoint[] };
