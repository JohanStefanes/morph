/** Question shapes accepted by the local Laya API (`laya-run serve`, POST /decide). */
export type ChoiceQuestion<K extends string = string> = { type: "choice"; instructions: string; criteria: Record<K, string> };
export type ScoreQuestion = { type: "score"; instructions: string; criteria: string[] };
export type NoulQuestion = { type: "noul"; instructions: string };

const choice = <K extends string>(instructions: string, criteria: Record<K, string>): ChoiceQuestion<K> => ({
  type: "choice",
  instructions,
  criteria,
});
const score = (instructions: string, criteria: string[]): ScoreQuestion => ({ type: "score", instructions, criteria });
const noul = (instructions: string): NoulQuestion => ({ type: "noul", instructions });

/**
 * The full question schema. Laya answers every question against the same text in one
 * call, so we ask every signal every time (speculative fan-out) and let code decide
 * which ones matter for the chosen intent.
 *
 * Criteria rules: self-contained, non-overlapping, every signal has an escape option,
 * and never ask the model to extract values, count or do date math.
 * `intent` is documentation only: it has more than Laya's 20-option limit, which is fine
 * because the keyword classifier picks the card (see `signalQuestions` below).
 */
export const questions = {
  // ── Which UI ────────────────────────────────────────────────
  intent: choice("What is the person trying to create with this text", {
    event: "Scheduling a meeting, meal, call or gathering at a time, usually with other people",
    reminder: "Asking to be reminded to do a single task themselves, e.g. 'remind me to…'",
    todo: "Listing several separate things to do or buy",
    timer: "Starting a timer, countdown, focus session or stopwatch for a duration",
    habit: "Something they want to do repeatedly as a routine, e.g. daily or weekly",
    color: "Referring to a color: a hex code, rgb value, or a described color",
    split: "Dividing an amount of money between several people",
    expense: "Recording money they spent on something",
    convert: "Converting a value from one unit of measurement to another",
    calc: "A math calculation or percentage that is not splitting money or converting units",
    travel: "Planning a trip, flight, train or stay to a destination",
    poll: "Asking a group to choose between options",
    contact: "Saving a person's name with a phone number or email address",
    link: "Saving a web link or URL, optionally with a note",
    countdown: "Counting the days until a future date, holiday or event",
    timezone: "Converting a time of day between time zones or cities, or asking the time somewhere",
    weather: "Asking about the weather, temperature or forecast somewhere",
    translate: "Asking to translate a word or sentence into another language",
    random: "Asking for a random result: rolling dice, flipping a coin, a random number or letting chance pick",
    goal: "Tracking progress toward a numeric target, such as 4 of 12 books read or money saved",
    note: "Writing a thought, idea or note that is none of the above",
    none: "Too short, unclear or unfinished to tell yet",
  }),

  readiness: score("How complete is this input for what the person is creating", [
    "Just started, key details missing",
    "Partially specified, some details present",
    "Fully specified, ready to act on",
  ]),

  // ── Signals that pick the UI variant ────────────────────────
  isQuestion: noul("The text is a question rather than an instruction or statement"),
  recurring: noul("The text describes something that repeats on a schedule"),
  urgency: score("How urgent or time-sensitive the text sounds", [
    "Not urgent at all",
    "Somewhat time-sensitive",
    "Urgent, needs attention immediately",
  ]),
  tone: choice("The emotional tone of the text", {
    neutral: "Plain and factual, no clear emotion",
    positive: "Happy, grateful or content",
    excited: "Enthusiastic or looking forward to something",
    stressed: "Worried, frustrated or under pressure",
    reflective: "Thoughtful, calm or introspective",
  }),
  eventMode: choice("How the gathering or meeting would take place", {
    in_person: "Meeting physically at a place",
    video_call: "A video call such as Zoom, Meet or FaceTime",
    phone_call: "A phone call",
    unspecified: "Not mentioned or not a meeting",
  }),
  transport: choice("How the person would travel", {
    flight: "By plane",
    train: "By train",
    bus: "By bus",
    car: "By car or road trip",
    unspecified: "Not mentioned or not about travel",
  }),
  tripType: choice("The purpose of the trip", {
    work: "Work or business travel",
    leisure: "Holiday, vacation or personal visit",
    unspecified: "Not mentioned or not about travel",
  }),
  expenseCategory: choice("What the money was spent on", {
    food: "Food, groceries, restaurants or drinks",
    transport: "Cabs, fuel, tickets or commuting",
    shopping: "Clothes, gadgets or other purchases",
    bills: "Rent, utilities, subscriptions or recharges",
    entertainment: "Movies, events, games or outings",
    health: "Medicine, doctor or fitness",
    other: "Something else or not about spending",
  }),
  colorMood: choice("The feel of the color described", {
    warm: "Reds, oranges, yellows",
    cool: "Blues, greens, purples",
    neutral: "Greys, beiges, off-whites",
    vivid: "Very bright and saturated",
    pastel: "Soft and light",
    dark: "Deep and dark",
  }),
  timerKind: choice("What kind of timer is wanted", {
    countdown: "A plain countdown for a duration",
    focus: "A focus or deep-work session",
    break: "A rest or break",
    stopwatch: "Counting up with no end time",
  }),
  hasExplicitOptions: noul("The text names two or more explicit options to pick between"),
  isShoppingList: noul("The listed items are things to buy"),
};

export const QUESTION_COUNT = Object.keys(questions).length;

/**
 * What Laya is actually asked. It picks the right card only ~1 in 4 times on a 20-way choice
 * (see README), so `intent` and `readiness` come from the keyword classifier and Laya answers
 * the narrow signal questions, where it is right ~3 in 4 times.
 */
export const signalQuestions = Object.fromEntries(
  Object.entries(questions).filter(([id]) => id !== "intent" && id !== "readiness"),
) as Omit<typeof questions, "intent" | "readiness">;
export const SIGNAL_QUESTION_COUNT = Object.keys(signalQuestions).length;
