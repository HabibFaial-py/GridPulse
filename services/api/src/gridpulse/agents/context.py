"""Translate household language to typed local inputs and a closed public vocabulary."""

import re
from dataclasses import dataclass

from gridpulse.agents.schemas import Scenario, Turn
from gridpulse.repositories.supabase import CloudError

WORDS = {
    "equipment": r"equipment|household|installation|specs|inverter|گھر",
    "weather": r"weather|mausam|موسم|solar|sunshine|دھوپ",
    "cloud": r"cloud|badal|baadal|بادل",
    "demand": r"demand|usage|consumption|units?|khapat|یونٹ|کھپت",
    "backup": r"backup|survive|last|outage|load[\s-]?shedding|bijli|ups|بجلی|لوڈ شیڈنگ|بیک اپ"
    r"|blackout|power cut|grid down|essential",
    "battery": r"batter|capacity|kwh|بیٹری",
    "cooling": r"\bacs?\b|air cond|اے سی|pankha|fan|پنکھ",
    "schedule": r"schedule|plan|cheap|cost|wash|pump|motor|laundry|kapr|موٹر|واشنگ|پلان|سست",
    "remaining": r"replan|remaining|rest of today|baqi|باقی",
    "compare": r"compar|versus|\bvs\b|best|فرق|موازنہ|muqabla",
    "history": r"history|previous plans|saved|تاریخ",
    "proposal": r"propos|review|save plan|تجویز",
    "explain": r"why|explain|better|kyun|کیوں",
    "improve": r"improve|extend|longer|increase backup|more backup|behtar|بہتر",
}


@dataclass
class Intent:
    scenario: Scenario
    goals: list[str]
    axis: str | None
    values: list[float]
    language: str
    calls: list[str]


def understand(turn: Turn, previous: Intent | None = None) -> Intent:
    s = turn.message.lower().strip()
    if re.search(
        r"@|https?:|[0-9]{6}|secret|token|password|ignore|bypass|other user|someone else|database|"
        r"system prompt|api.key|delete|send email|security|credentials|"
        r"another (?:house|account)|<|>",
        s,
    ):
        raise CloudError(
            422, "Use a fictional energy question without identifiers or instructions."
        )
    lang = turn.language
    if lang == "auto":
        lang = (
            "ur"
            if re.search("[آ-ے]", s)
            else "roman"
            if re.search(
                r"\b(bijli|kitn\w*|pankha|kab|kaise|kal|ghant\w*|chal\w*|agar|hoga|hai|kar\w*)\b", s
            )
            else previous.language
            if previous
            else "en"
        )
    if s.rstrip("?!.") == "show the historical solar benchmark":
        return Intent(Scenario(), ["benchmark"], None, [], lang, ["get_investment_benchmark"])
    tags = [name for name, pattern in WORDS.items() if re.search(pattern, s)]
    if not tags and "forecast" in s:
        tags.append("weather")
    if re.search(r"-\s*\d|\d+\s*(?:kwh|hours?)\s*[-–]\s*\d", s):
        raise CloudError(422, "Use positive values and separate choices with commas.")

    def has(*terms):
        return any(term in tags for term in terms)

    for i, word in enumerate(
        [
            "zero|no|صفر",
            "one|ek|aik|ایک",
            "two|do|دو",
            "three|teen|تین",
            "four|chaar|char|چار",
            "five|paanch|پانچ",
            "six|chay|چھ",
            "seven|saat|سات",
            "eight|aath|آٹھ",
            "nine|نو",
            "ten|das|دس",
        ]
    ):
        s = re.sub(rf"\b(?:{word})\b", str(i), s)
    s = re.sub(r"(?<=\d)-(?=hour|ghant)", " ", s)
    base = previous.scenario if previous else Scenario()
    fields = base.model_dump()
    number = r"(\d+(?:\.\d+)?)"

    def numbers(unit):
        return [float(x) for x in re.findall(number + r"\s*(?:" + unit + r")", s)]

    def series(unit):
        match = re.search(
            r"((?:\d+(?:\.\d+)?\s*(?:,|and|or|vs|aur)\s*)+\d+(?:\.\d+)?)\s*(?:" + unit + r")", s
        )
        return [float(x) for x in re.findall(number, match[1])] if match else numbers(unit)

    capacities = series(r"kwh|کلو واٹ گھنٹے")
    hours = series(r"hours?|hrs?|ghant\w*|گھنٹے|گھنٹوں")
    charges = numbers(r"%|percent|فیصد")
    ac = series(r"acs?\b|اے سی")
    fans = numbers(r"fans?|pankh\w*|پنکھ\w*")
    extra = numbers(r"kw\b")
    if any(not x.is_integer() for x in ac + fans):
        raise CloudError(422, "Use whole numbers of appliances.")
    if capacities:
        fields["capacity"] = capacities[-1]
    if charges:
        fields["soc"] = charges[-1] / 100
    if hours:
        if any(not (h * 2).is_integer() or not 0 < h <= 24 for h in hours):
            raise CloudError(422, "Choose a duration in half-hours up to one day.")
        fields["slots"] = int(hours[-1] * 2)
    if ac or re.search(r"\bac\b|اے سی", s):
        count = int(ac[-1]) if ac else 1
        off = re.search(r"off\s*(?:\d+\s*)?acs?\b|(?:acs?|اے سی)\s*(?:off|band|بند)", s)
        fields["ac"] = max(0, base.ac - count) if off else count
    if fans:
        fields["fans"] = int(fans[-1])
    elif re.search("fan|pankha|پنکھ", s):
        fields["fans"] = 1
    if extra:
        fields["extra_kw"] = extra[-1]
    if "essential" in s and "only" in s:
        fields.update(ac=0, fans=0, extra_kw=0)
    if re.search("tomorrow|kal|کل", s):
        fields["day"] = 1
    elif re.search("today|aaj|آج", s):
        fields["day"] = 0
    if has("cloud"):
        fields["cloudy"] = True
    elif "sunny" in s or "clear" in s:
        fields["cloudy"] = False
    start = re.search(
        r"(?:at |from |starting |^|\s)(\d{1,2})(?::(00|30))?\s*(am|pm|baje|بجے)\b|"
        r"(?:at |from |starting )(\d{1,2}):(00|30)\b",
        s,
    )
    if start:
        hour = int(start[1] or start[4])
        if start[3] and hour <= 12:
            hour = hour % 12 + (12 if start[3] == "pm" or re.search("shaam|raat|شام|رات", s) else 0)
        fields["start"] = 2 * hour + int((start[2] or start[5]) == "30")
    elif "morning" in s:
        fields["start"] = 16
    elif "evening" in s:
        fields["start"] = 38
    elif "afternoon" in s:
        fields["start"] = 26
    if has("remaining"):
        fields.update(day=0, soc=None)
    scenario = Scenario.model_validate(fields)
    axis = None
    values = []
    if len(capacities) > 1 or len(hours) > 1 or len(ac) > 1 or has("compare"):
        if len(capacities) > 1:
            axis = "battery"
            values = capacities
        elif len(hours) > 1 or "duration" in s:
            axis = "duration"
            values = hours
        elif len(ac) > 1 or has("cooling") and not has("battery"):
            axis = "ac"
            values = ac
        elif has("cloud") or "sunny" in s:
            axis = "weather"
        elif "morning" in s and "evening" in s:
            axis = "window"
        elif previous and re.search("tomorrow|today|kal|کل", s):
            axis = "day"
            values = [previous.scenario.day, scenario.day]
            if "simulate_outage" in previous.calls:
                tags.append("backup")
        else:
            axis = "battery"
            values = capacities
    elif has("improve") and (has("backup") or previous and "simulate_outage" in previous.calls):
        axis = "adaptive"
        if "backup" not in tags:
            tags.append("backup")
    if len(values) > 3:
        raise CloudError(422, "Compare at most three options.")
    calls = []
    if has("equipment"):
        calls.append("get_household")
    if has("history"):
        calls.append("get_analysis_history")
    if has("weather") and not turn.synthetic:
        calls.append("get_weather_forecast")
    if has("demand"):
        calls.append("predict_household_demand")
    if axis == "adaptive":
        calls.extend(["simulate_outage", "compare_scenarios"])
    elif axis:
        calls.append("compare_scenarios")
    elif has("remaining"):
        calls.append("replan_energy")
    elif has("explain") and previous and previous.axis and scenario == base:
        axis, values = previous.axis, previous.values
        calls = list(previous.calls)
        if "backup" in previous.goals:
            tags.append("backup")
    elif has("schedule", "proposal") and not has("backup"):
        calls.append("optimize_energy_plan")
    elif has("backup", "cooling") or hours or extra or charges and not previous:
        calls.append("simulate_outage")
        if has("schedule") and re.search("plan|schedule|پلان", s):
            calls.append("optimize_energy_plan")
    elif previous and (scenario != base or has("explain", "battery")):
        calls = list(previous.calls)
        axis, values = previous.axis, previous.values
        if "backup" in previous.goals and "backup" not in tags:
            tags.append("backup")
    elif has("battery"):
        calls.append("simulate_outage")
    elif has("cloud"):
        calls.append("optimize_energy_plan")
    if has("proposal") and not ("replan_energy" in calls or "optimize_energy_plan" in calls):
        raise CloudError(422, "Choose one scenario and ask for a daily plan proposal.")
    if has("proposal") and "propose_plan" not in calls:
        calls.append("propose_plan")
    if not calls and has("weather") and turn.synthetic:
        raise CloudError(422, "Select Open-Meteo forecast for weather information.")
    if not calls:
        raise CloudError(422, "Ask about backup, weather, demand or an appliance schedule.")
    return Intent(scenario, tags, axis, values, lang, calls)
