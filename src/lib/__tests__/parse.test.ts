import { describe, expect, test } from "bun:test";
import { parseEvent } from "@/lib/parse/event";
import { parseReminder } from "@/lib/parse/reminder";
import { parseTodo } from "@/lib/parse/todo";
import { parseTimer, formatClock } from "@/lib/parse/timer";
import { parseHabit } from "@/lib/parse/habit";
import { parseColor } from "@/lib/parse/color";
import { parseSplit } from "@/lib/parse/split";
import { parseExpense } from "@/lib/parse/expense";
import { formatAmount } from "@/lib/parse/common";
import { parseConvert } from "@/lib/parse/convert";
import { evaluate, parseCalc } from "@/lib/parse/calc";
import { parseTravel } from "@/lib/parse/travel";
import { parsePoll } from "@/lib/parse/poll";
import { parseContact } from "@/lib/parse/contact";
import { parseLink } from "@/lib/parse/link";
import { parseNote } from "@/lib/parse/note";
import { shades, hexToOklch, oklchToHex } from "@/lib/color";

// Tuesday 22 Sep 2026, 10:00 local
const REF = new Date(2026, 8, 22, 10, 0);

describe("event", () => {
  test("dinner with priya friday 8pm", () => {
    const e = parseEvent("dinner with priya friday 8pm", REF);
    expect(e.title).toBe("Dinner");
    expect(e.people).toEqual(["Priya"]);
    expect(e.date?.getDay()).toBe(5);
    expect(e.date?.getHours()).toBe(20);
    expect(e.hasTime).toBe(true);
  });
  test("on zoom → link", () => {
    const e = parseEvent("dinner with priya friday 8pm on zoom", REF);
    expect(e.link).toBe("Zoom");
    expect(e.people).toEqual(["Priya"]);
    expect(e.title).toBe("Dinner");
  });
  test("multiple people", () => {
    expect(parseEvent("lunch with rahul and anna tomorrow", REF).people).toEqual(["Rahul", "Anna"]);
  });
  test("partial: no date", () => {
    const e = parseEvent("coffee with sam", REF);
    expect(e.date).toBeNull();
    expect(e.title).toBe("Coffee");
  });
  test("location", () => {
    const e = parseEvent("team sync at blue tokai monday 10am", REF);
    expect(e.location).toBe("Blue Tokai");
    expect(e.title).toBe("Team sync");
  });
  test("empty", () => {
    expect(parseEvent("", REF).title).toBe("");
  });
});

describe("reminder", () => {
  test("remind me to call mom tomorrow", () => {
    const r = parseReminder("remind me to call mom tomorrow", REF);
    expect(r.task).toBe("Call mom");
    expect(r.when?.getDate()).toBe(23);
    expect(r.hasTime).toBe(false);
  });
  test("urgent word stripped", () => {
    expect(parseReminder("remind me to pay rent tomorrow urgent", REF).task).toBe("Pay rent");
  });
  test("with time", () => {
    const r = parseReminder("remind me to stretch at 4pm", REF);
    expect(r.hasTime).toBe(true);
    expect(r.task).toBe("Stretch");
  });
  test("no time", () => {
    expect(parseReminder("remind me to water plants", REF).when).toBeNull();
  });
  test("don't forget", () => {
    expect(parseReminder("don't forget to email ravi", REF).task).toBe("Email ravi");
  });
});

describe("todo", () => {
  test("buy milk, eggs, bread and coffee", () => {
    const t = parseTodo("buy milk, eggs, bread and coffee");
    expect(t.items).toEqual(["Milk", "Eggs", "Bread", "Coffee"]);
    expect(t.verb).toBe("buy");
  });
  test("newlines", () => expect(parseTodo("wash car\nfile taxes").items).toEqual(["Wash car", "File taxes"]));
  test("ampersand", () => expect(parseTodo("pens & paper").items).toEqual(["Pens", "Paper"]));
  test("drops empties", () => expect(parseTodo("a,, b ,").items).toEqual(["A", "B"]));
  test("prefix", () => expect(parseTodo("todo: laundry; dishes").items).toEqual(["Laundry", "Dishes"]));
});

describe("timer", () => {
  test("25 min focus", () => expect(parseTimer("25 min focus")).toEqual({ seconds: 1500, label: "Focus" }));
  test("timer 10 minutes", () => expect(parseTimer("timer 10 minutes").seconds).toBe(600));
  test("1h 30m", () => expect(parseTimer("1h 30m").seconds).toBe(5400));
  test("pomodoro", () => expect(parseTimer("pomodoro").seconds).toBe(1500));
  test("no duration", () => expect(parseTimer("stopwatch").seconds).toBeNull());
  test("seconds", () => expect(parseTimer("45 sec plank").seconds).toBe(45));
  test("clock", () => {
    expect(formatClock(1500)).toBe("25:00");
    expect(formatClock(5400)).toBe("1:30:00");
  });
});

describe("habit", () => {
  test("meditate every morning", () => {
    const h = parseHabit("meditate every morning");
    expect(h.title).toBe("Meditate");
    expect(h.days).toHaveLength(7);
    expect(h.label).toBe("Every morning");
  });
  test("gym 3x a week", () => {
    const h = parseHabit("gym 3x a week");
    expect(h.title).toBe("Gym");
    expect(h.perWeek).toBe(3);
    expect(h.days).toEqual([1, 3, 5]);
  });
  test("weekday names", () => expect(parseHabit("run on monday and thursday").days).toEqual([1, 4]));
  test("daily", () => expect(parseHabit("read daily").title).toBe("Read"));
  test("weekdays", () => expect(parseHabit("journal weekdays").days).toEqual([1, 2, 3, 4, 5]));
});

describe("color", () => {
  test("hex 6", () => expect(parseColor("#ff6b35").hex).toBe("#ff6b35"));
  test("hex 3", () => expect(parseColor("#f60").hex).toBe("#ff6600"));
  test("rgb", () => expect(parseColor("rgb(255, 107, 53)").hex).toBe("#ff6b35"));
  test("named, last word wins", () => {
    const c = parseColor("a warm sunset orange");
    expect(c.source).toBe("named");
    expect(c.name).toBe("orange");
  });
  test("minecraft diamond → reference color", () => {
    expect(parseColor("minecraft diamond")).toEqual({ hex: "#4aedd9", name: "minecraft diamond", source: "named" });
  });
  test("reference beats plain name", () => expect(parseColor("tiffany blue").hex).toBe("#0abab5"));
  test("hyphen and spacing variants", () => expect(parseColor("coca-cola red").hex).toBe("#f40009"));
  test("gem", () => expect(parseColor("ruby").name).toBe("ruby"));
  test("evocative word when nothing else", () => expect(parseColor("the color of the ocean").name).toBe("ocean"));
  test("plain name still beats evocative", () => expect(parseColor("a warm sunset orange").name).toBe("orange"));
    test("mood fallback", () => expect(parseColor("something cozy", "warm").source).toBe("mood"));
  test("nothing", () => expect(parseColor("hmm").hex).toBeNull());
  test("oklch round trip and 5 shades", () => {
    const o = hexToOklch("#3b5bdb")!;
    expect(oklchToHex(o)).toBe("#3b5bdb");
    expect(shades("#ff6b35")).toHaveLength(5);
  });
});

describe("split", () => {
  test("split 2400 between 3", () => expect(parseSplit("split 2400 between 3")).toEqual({ total: 2400, people: 3, currency: "CHF" }));
  test("dollars", () => expect(parseSplit("split $90 among four").currency).toBe("$"));
  test("names", () => expect(parseSplit("split 900 between me, rahul and priya").people).toBe(3));
  test("ways", () => expect(parseSplit("1,200 4 ways").total).toBe(1200));
  test("partial", () => expect(parseSplit("split 500")).toEqual({ total: 500, people: null, currency: "CHF" }));
});

describe("formatAmount", () => {
  test("CHF is the default, Swiss grouping", () => expect(formatAmount(1250)).toMatch(/^CHF 1['’]250$/));
  test("CHF with rappen", () => expect(formatAmount(12.5)).toBe("CHF 12.50"));
  test("other currencies keep their symbol", () => expect(formatAmount(1250.5, "$")).toBe("$1,250.50"));
});

describe("expense", () => {
  test("spent 450 on uber", () => expect(parseExpense("spent 450 on uber")).toMatchObject({ amount: 450, item: "Uber" }));
  test("CHF prefix", () => expect(parseExpense("paid CHF 1,299 for headphones")).toMatchObject({ amount: 1299, currency: "CHF", item: "Headphones" }));
  test("Swiss grouping", () => expect(parseExpense("spent 1'250.50 on rent").amount).toBe(1250.5));
  test("Fr. prefix and franken suffix", () => {
    expect(parseExpense("Fr. 24 for pizza").amount).toBe(24);
    expect(parseExpense("pizza 24 franken").item).toBe("Pizza");
  });
  test("at", () => expect(parseExpense("120 at starbucks").item).toBe("Starbucks"));
  test("no amount", () => expect(parseExpense("spent on lunch").amount).toBeNull());
  test("k suffix", () => expect(parseExpense("spent 2k on groceries").amount).toBe(2000));
});

describe("convert", () => {
  test("5 miles in km", () => {
    const c = parseConvert("5 miles in km");
    expect(c.from).toBe("mi");
    expect(c.to).toBe("km");
    expect(c.result).toBeCloseTo(8.047, 2);
  });
  test("72f to c", () => expect(parseConvert("72f to c").result).toBeCloseTo(22.22, 1));
  test("kg to lbs", () => expect(parseConvert("10 kg to lbs").result).toBeCloseTo(22.05, 1));
  test("partial with default target", () => expect(parseConvert("100 km").to).toBe("mi"));
  test("degrees phrasing", () => expect(parseConvert("30 degrees c in f").result).toBeCloseTo(86, 1));
  test("nothing", () => expect(parseConvert("hello").value).toBeNull());
});

describe("calc", () => {
  test("18% of 3450", () => expect(parseCalc("18% of 3450").result).toBeCloseTo(621));
  test("(120+80)*3", () => expect(parseCalc("(120+80)*3").result).toBe(600));
  test("precedence", () => expect(evaluate("2+3*4^2")).toBe(50));
  test("right assoc power", () => expect(evaluate("2^3^2")).toBe(512));
  test("unary minus", () => expect(evaluate("-3+5")).toBe(2));
  test("x and ÷", () => expect(parseCalc("12 x 4 ÷ 2").result).toBe(24));
  test("invalid", () => expect(parseCalc("(1+").result).toBeNull());
  test("percent off", () => expect(parseCalc("20% off 1500").result).toBe(1200));
});

describe("travel", () => {
  test("flight to goa next weekend", () => {
    const t = parseTravel("flight to goa next weekend", REF);
    expect(t.destination).toBe("Goa");
    expect(t.start?.getDay()).toBe(6);
    expect(t.end?.getDay()).toBe(0);
  });
  test("range", () => {
    const t = parseTravel("trip to tokyo 12-15 oct", REF);
    expect(t.destination).toBe("Tokyo");
    expect(t.start?.getDate()).toBe(12);
    expect(t.end?.getDate()).toBe(15);
  });
  test("origin", () => {
    const t = parseTravel("train from mumbai to pune tomorrow", REF);
    expect(t.origin).toBe("Mumbai");
    expect(t.destination).toBe("Pune");
  });
  test("multi-word", () => expect(parseTravel("trip to new york", REF).destination).toBe("New York"));
  test("no destination", () => expect(parseTravel("flight", REF).destination).toBeNull());
});

describe("poll", () => {
  test("pizza or burgers for friday?", () => {
    const p = parsePoll("pizza or burgers for friday?");
    expect(p.options).toEqual(["Pizza", "Burgers"]);
    expect(p.title).toBe("Pizza or burgers for friday?");
  });
  test("stem from question words", () => {
    const p = parsePoll("should we get pizza or burgers");
    expect(p.options).toEqual(["Pizza", "Burgers"]);
    expect(p.title).toBe("Should we get?");
  });
  test("colon stem", () => {
    const p = parsePoll("lunch: thai, sushi or tacos");
    expect(p.title).toBe("Lunch?");
    expect(p.options).toEqual(["Thai", "Sushi", "Tacos"]);
  });
  test("vs", () => expect(parsePoll("tabs vs spaces").options).toEqual(["Tabs", "Spaces"]));
  test("no options", () => expect(parsePoll("pizza").options).toEqual([]));
});

describe("contact", () => {
  test("rahul 98200 12345 rahul@mail.com", () => {
    const c = parseContact("rahul 98200 12345 rahul@mail.com");
    expect(c).toEqual({ name: "Rahul", phone: "98200 12345", email: "rahul@mail.com", initials: "R" });
  });
  test("+91", () => expect(parseContact("anna sharma +91 98765 43210").phone).toBe("+91 98765 43210"));
  test("initials", () => expect(parseContact("anna sharma a@b.co").initials).toBe("AS"));
  test("email only", () => expect(parseContact("sam@x.io").name).toBe(""));
  test("save prefix", () => expect(parseContact("save priya 9820012345").name).toBe("Priya"));
});

describe("link", () => {
  test("https://vercel.com/blog check later", () => {
    const l = parseLink("https://vercel.com/blog check later");
    expect(l.domain).toBe("vercel.com");
    expect(l.monogram).toBe("V");
    expect(l.note).toBe("Check later");
  });
  test("www", () => expect(parseLink("www.example.org").domain).toBe("example.org"));
  test("bare domain", () => expect(parseLink("read linear.app/method").url).toBe("https://linear.app/method"));
  test("trailing punctuation", () => expect(parseLink("see https://a.dev/x.").url).toBe("https://a.dev/x"));
  test("no url", () => expect(parseLink("nothing here").url).toBeNull());
});

describe("note", () => {
  test("single line", () => expect(parseNote("thinking about moving to a smaller place").title).toBe("Thinking about moving to a smaller place"));
  test("multi line", () => expect(parseNote("idea\nbuild a thing")).toEqual({ title: "Idea", body: "build a thing" }));
  test("sentences", () => expect(parseNote("Big day today. Shipped the thing and it went well").body).toBe("Shipped the thing and it went well"));
  test("empty", () => expect(parseNote("").title).toBe(""));
  test("trims", () => expect(parseNote("  hello   world ").title).toBe("Hello world"));
});

import { parseCountdown } from "@/lib/parse/countdown";
import { dayShift, formatIn, parseTimezone, wallTimeToInstant } from "@/lib/parse/timezone";
import { parseRandom, rollRandom } from "@/lib/parse/random";
import { parseGoal } from "@/lib/parse/goal";

describe("countdown", () => {
  test("days until christmas", () => expect(parseCountdown("days until christmas", REF)).toMatchObject({ title: "Christmas", days: 94 }));
  test("holiday already passed rolls to next year", () => expect(parseCountdown("halloween", new Date(2026, 10, 5)).date?.getFullYear()).toBe(2027));
  test("dated event", () => {
    const c = parseCountdown("how many days till my birthday on dec 12", REF);
    expect(c.days).toBe(81);
    expect(c.title).toBe("My birthday");
  });
  test("tomorrow", () => expect(parseCountdown("countdown to launch tomorrow", REF).days).toBe(1));
  test("nothing", () => expect(parseCountdown("countdown", REF).days).toBeNull());
});

describe("timezone", () => {
  const at = new Date(Date.UTC(2026, 0, 15, 12, 0)); // January: no DST in the US
  test("3pm pst in ist", () => {
    const tz = parseTimezone("3pm pst in ist", at);
    expect(tz.from.tz).toBe("America/Los_Angeles");
    expect(tz.to?.tz).toBe("Asia/Kolkata");
    expect(formatIn("America/Los_Angeles", tz.instant!)).toBe("3:00 PM");
    expect(formatIn("Asia/Kolkata", tz.instant!)).toBe("4:30 AM");
    expect(dayShift("America/Los_Angeles", "Asia/Kolkata", tz.instant!)).toBe(1);
  });
  test("time in tokyo is now, local → tokyo", () => {
    const tz = parseTimezone("what time is it in tokyo", at);
    expect(tz.isNow).toBe(true);
    expect(tz.to?.label).toBe("Tokyo");
  });
  test("single zone after a time is the source", () => expect(parseTimezone("9am london", at).from.label).toBe("London"));
  test("24h clock", () => expect(formatIn("Europe/Paris", parseTimezone("14:30 paris to new york", at).instant!)).toBe("2:30 PM"));
  test("DST-aware wall time", () => {
    const summer = new Date(Date.UTC(2026, 6, 1, 12));
    expect(formatIn("America/New_York", wallTimeToInstant("America/New_York", 9, 0, summer))).toBe("9:00 AM");
  });
});

describe("random", () => {
  test("2d6", () => expect(parseRandom("roll 2d6")).toEqual({ kind: "dice", count: 2, sides: 6 }));
  test("a die", () => expect(parseRandom("roll a die")).toEqual({ kind: "dice", count: 1, sides: 6 }));
  test("coin", () => expect(parseRandom("flip a coin")).toEqual({ kind: "coin" }));
  test("range", () => expect(parseRandom("random number 1-100")).toEqual({ kind: "number", min: 1, max: 100 }));
  test("pick", () => expect(parseRandom("pick one: tacos, sushi or pizza")).toEqual({ kind: "pick", options: ["Tacos", "Sushi", "Pizza"] }));
  test("rolls stay in range", () => {
    const rolls = Array.from({ length: 200 }, () => Number(rollRandom({ kind: "dice", count: 1, sides: 6 })[0]));
    expect(Math.min(...rolls)).toBeGreaterThanOrEqual(1);
    expect(Math.max(...rolls)).toBeLessThanOrEqual(6);
  });
});

describe("goal", () => {
  test("read 12 books this year, 4 done", () => expect(parseGoal("read 12 books this year, 4 done")).toMatchObject({ current: 4, target: 12, unit: "books" }));
  test("x of y", () => expect(parseGoal("4 of 10 workouts")).toMatchObject({ current: 4, target: 10 }));
  test("slash", () => expect(parseGoal("pages 120/300")).toMatchObject({ current: 120, target: 300 }));
  test("money with k", () => expect(parseGoal("save 50k for a trip, saved 12k")).toMatchObject({ current: 12000, target: 50000 }));
  test("no target", () => expect(parseGoal("learn piano").target).toBeNull());
});

import { parseWeather, skyFor } from "@/lib/parse/weather";

describe("weather", () => {
  test("weather in zurich rn", () => expect(parseWeather("weather in zurich rn")).toEqual({ place: "Zurich", day: "now", span: 1 }));
  test("multi-word place, tomorrow", () => expect(parseWeather("what's the weather in new york tomorrow?")).toEqual({ place: "New York", day: "tomorrow", span: 1 }));
  test("German", () => expect(parseWeather("wie ist das Wetter heute in Zürich")).toEqual({ place: "Zürich", day: "today", span: 1 }));
  test("next 3 days", () => expect(parseWeather("weather in zurich in the next 3 days")).toEqual({ place: "Zurich", day: "now", span: 3 }));
  test("number word", () => expect(parseWeather("weather zurich next three days")).toMatchObject({ place: "Zurich", span: 3 }));
  test("3-day forecast", () => expect(parseWeather("3-day forecast for zurich")).toMatchObject({ place: "Zurich", span: 3 }));
  test("German span", () => expect(parseWeather("wetter in zürich die nächsten 3 tage")).toMatchObject({ place: "Zürich", span: 3 }));
  test("this week", () => expect(parseWeather("weather in bern this week")).toMatchObject({ place: "Bern", span: 7 }));
  test("span is capped", () => expect(parseWeather("weather next 30 days").span).toBe(7));
  test("no place", () => expect(parseWeather("weather rn").place).toBeNull());
  test("is it raining", () => expect(parseWeather("is it raining in london").place).toBe("London"));
  test("sky codes", () => {
    expect(skyFor(0).sky).toBe("clear");
    expect(skyFor(61).sky).toBe("rain");
    expect(skyFor(95).sky).toBe("storm");
  });
});

import { parseTranslate } from "@/lib/parse/translate";

describe("translate", () => {
  test("translate X to Y", () => expect(parseTranslate("translate good morning to french")).toEqual({ text: "good morning", to: "fr" }));
  test("keeps case", () => expect(parseTranslate("Translate: Where is the station? into Italian")).toEqual({ text: "Where is the station", to: "it" }));
  test("last language wins", () => expect(parseTranslate("translate 'go to bed' to german")).toEqual({ text: "go to bed", to: "de" }));
  test("how do you say", () => expect(parseTranslate("how do you say thank you in japanese?")).toEqual({ text: "thank you", to: "ja" }));
  test("what does X mean", () => expect(parseTranslate("what does merci mean in english")).toEqual({ text: "merci", to: "en" }));
  test("German", () => expect(parseTranslate("was heisst Bahnhof auf Englisch")).toEqual({ text: "Bahnhof", to: "en" }));
  test("ins Französische", () => expect(parseTranslate("übersetze guten Morgen ins Französische")).toEqual({ text: "guten Morgen", to: "fr" }));
  test("no language", () => expect(parseTranslate("translate Grüezi mitenand")).toEqual({ text: "Grüezi mitenand", to: null }));
});
