"""Server-controlled tool loop. Free-tier requests contain only enumerated concepts."""

from dataclasses import replace
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict

from gridpulse.agents.context import understand
from gridpulse.agents.provider import Brief, Call
from gridpulse.agents.registry import TOOLS
from gridpulse.agents.science import Science, alternatives
from gridpulse.forecasting.weather import KARACHI
from gridpulse.repositories.supabase import CloudError
from gridpulse.simulation.benchmark import public_operating_comparison
from gridpulse.simulation.reference import create_reference_household


class Metrics(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    cost: float
    solar_kwh: float
    reliability: float


async def history(account, home_id):
    repo, token, user = account
    items = await repo.data(
        "energy_analyses",
        token=token,
        params={
            "installation_id": f"eq.{home_id}",
            "owner_id": f"eq.{user}",
            "select": "analysis_date,summary_metrics",
            "order": "created_at.desc",
            "limit": 3,
        },
    )
    return {
        "history": [
            {
                "day": date.fromisoformat(item["analysis_date"]),
                **Metrics.model_validate(item["summary_metrics"]).model_dump(),
            }
            for item in items
        ]
    }


def compare_rows(rows):
    first = rows[0]
    metric = "cost_pkr" if "cost_pkr" in first else "unmet_kwh"
    for row in rows:
        row["difference"] = row[metric] - first[metric]
    # Comparing costs across unequal service levels can reward shedding load.
    comparable = metric != "cost_pkr" or all(r["unmet_kwh"] < 1e-6 for r in rows)
    lowest = min(r[metric] for r in rows)
    return {
        "options": rows,
        "metric": metric,
        "lowest": [r["label"] for r in rows if comparable and abs(r[metric] - lowest) < 1e-6],
    }


async def dispatch(name, science, intent, account, results):
    s = intent.scenario
    if name == "get_investment_benchmark":
        try:
            return public_operating_comparison()
        except (OSError, ValueError):
            raise CloudError(503, "Historical benchmark unavailable.") from None
    if name == "get_household":
        config = science.config
        ref = create_reference_household()
        return dict(
            capacity_kwh=(config.battery or ref.battery).capacity_kwh,
            solar_kwp=(config.solar or ref.solar).rated_dc_kw,
            inverter_kw=(config.solar or ref.solar).inverter_ac_kw,
            charge_pct=100 * config.midnight_soc,
        )
    if name == "get_analysis_history":
        return await history(account, science.turn.installation_id)
    if name == "compare_scenarios":
        rows = []
        for label, variant in alternatives(intent):
            window = label if intent.axis == "window" else None
            plan = (
                window
                or intent.axis in ("weather", "day")
                and "backup" not in intent.goals
                and "cooling" not in intent.goals
            )
            row = await science.run(
                "optimize_energy_plan" if plan else "simulate_outage", variant, window
            )
            rows.append({"label": label, **row})
        return compare_rows(rows)
    if name == "propose_plan":
        key = next((k for k in ("replan_energy", "optimize_energy_plan") if k in results), None)
        if not key:
            raise CloudError(422, "Calculate a plan before requesting review.")
        b = science.config.battery
        return dict(
            result=key,
            original_kwh=(b or create_reference_household().battery).capacity_kwh,
            can_update=bool(b and s.capacity and b.capacity_kwh != s.capacity),
        )
    return await science.run(name, s)


def explanation(results, lang, explain=False):
    def say(en, roman, ur):
        return {"en": en, "roman": roman, "ur": ur}[lang]

    if "get_investment_benchmark" in results:
        return "Compare grid expenditure and essential service for the same reference equipment."
    if comparison := results.get("compare_scenarios"):
        winners = ", ".join(comparison["lowest"])
        if not winners:
            return say(
                "Check unmet demand before comparing costs.",
                "Pehle bijli ki kami dekhein.",
                "پہلے بجلی کی کمی دیکھیں۔",
            )
        metric = comparison["metric"]
        values = [row[metric] for row in comparison["options"]]
        gap = max(values) - min(values)
        if explain and gap >= 0.005:
            amount = f"PKR {gap:.2f}" if metric == "cost_pkr" else f"{gap:.2f} kWh"
            subject = "grid cost" if metric == "cost_pkr" else "unmet energy"
            return say(
                f"{winners} had the lowest {subject} among the options tested. "
                f"The difference from the highest was {amount}.",
                f"{winners} mein sab se kam {subject} tha. Farq {amount} raha.",
                f"ان میں سب سے کم قدر {winners} کی تھی۔ سب سے زیادہ سے فرق {amount} تھا۔",
            )
        if metric == "cost_pkr":
            return say(
                f"Lowest grid cost among the tested plans — {winners}.",
                f"In plans mein sab se kam kharcha — {winners}.",
                f"آزمائے گئے منصوبوں میں سب سے کم لاگت — {winners}۔",
            )
        return say(
            f"Least unmet demand among tested options — {winners}. Check hours covered too.",
            f"In mein bijli ki sab se kam kami — {winners}. Backup ka waqt bhi dekhein.",
            f"ان میں بجلی کی سب سے کم کمی — {winners}۔ بیک اپ کا وقت بھی دیکھیں۔",
        )
    if row := results.get("simulate_outage"):
        t = f"{row['runtime_h']:g} h"
        if row["power_limited"]:
            return say(
                f"Full load is covered for {t}. Reduce simultaneous loads. "
                "More charge alone cannot overcome the power limit.",
                f"Poora load {t} tak chalega. Ek waqt mein kam cheezein chalayein. "
                "Sirf charge barhana kaafi nahi.",
                f"پورا لوڈ {t} تک چلے گا۔ ایک وقت میں کم چیزیں چلائیں۔ صرف چارج بڑھانا کافی نہیں۔",
            )
        if row["unmet_kwh"] > 1e-6:
            return say(
                f"Full load is covered for {t}. Reduce extra loads or start with more charge.",
                f"Poora load {t} tak chalega. Load kam karein ya charge barhayein.",
                f"پورا لوڈ {t} تک چلے گا۔ لوڈ کم کریں یا چارج بڑھائیں۔",
            )
        return say(
            f"The modeled load lasts through the full {t} outage. Check the simulated risks below.",
            f"Is hisaab se poora load {t} tak chal sakta hai. Neeche risk dekhein.",
            f"اس حساب سے پورا لوڈ {t} تک چل سکتا ہے۔ نیچے خطرہ دیکھیں۔",
        )
    if row := results.get("replan_energy") or results.get("optimize_energy_plan"):
        if row["unmet_kwh"] > 1e-6:
            return say(
                "Some demand goes unmet. Reduce load before relying on this schedule.",
                "Bijli kam hai. Pehle load kam karein.",
                "بجلی کم ہے۔ پہلے لوڈ کم کریں۔",
            )
        if explain and row["runs"]:
            solar = f"{row['cycle_window_solar_kwh']:.2f} kWh"
            grid = f"{row['cycle_window_import_kwh']:.2f} kWh"
            return say(
                f"During the scheduled cycles, solar serves {solar} of household load "
                f"and grid imports total {grid}. The plan also accounts for battery reserve.",
                f"In auqaat mein ghar ko solar se {solar} mile aur grid se {grid} liye gaye.",
                f"ان اوقات میں گھر کو شمسی توانائی سے {solar} ملے اور گرڈ سے {grid} لیے گئے۔",
            )
        return say(
            "Use the times below. The solver serves demand first, then weighs grid cost "
            "against battery reserve and cycling.",
            "Neeche diye gaye waqt par chalayein. Pehle load aur reserve, phir kam kharcha.",
            "نیچے دیے گئے وقت پر چلائیں۔ پہلے ضرورت اور ذخیرہ، پھر کم لاگت۔",
        )
    if "predict_household_demand" in results:
        return say(
            "This is an estimate of daily use. Check the source before planning.",
            "Yeh roz ki khapat ka andaza hai.",
            "یہ روز کی کھپت کا اندازہ ہے۔",
        )
    return say(
        "Review the source and assumptions below.", "Neeche tafseel dekhein.", "نیچے تفصیل دیکھیں۔"
    )


async def investigate(state, turn, config, account, previous, disconnected, progress):
    settings = state.settings
    intent = understand(turn, previous)
    if "get_investment_benchmark" in intent.calls and (turn.gemini or turn.installation_id):
        raise CloudError(
            403, "Choose local tool selection and the reference home for this benchmark."
        )
    if "get_analysis_history" in intent.calls and not turn.installation_id:
        raise CloudError(403, "History requires a signed-in home in local mode.")
    if "replan_energy" in intent.calls and turn.charge is None:
        raise CloudError(422, "Enter current charge and confirm completed activities under Replan.")
    science = Science(state, config, turn)
    results = {}
    provider = state.provider_factory(settings) if turn.gemini else None
    brief = Brief(
        intent.goals, intent.axis, previous.calls[-1] if previous else None, intent.language
    )
    feedback = []
    adaptive = intent.axis == "adaptive"
    for _ in range(settings.copilot_max_model_calls if provider else 1):
        if await disconnected():
            raise CloudError(499, "Request cancelled.")
        if provider:
            repo, _, user = account
            reserved = await repo.rpc(
                "reserve_copilot",
                {
                    "p_user": str(user),
                    "p_personal": settings.copilot_daily_user_limit,
                    "p_global": settings.copilot_daily_global_limit,
                },
            )
            if reserved is not True:
                raise CloudError(429, "Daily Gemini budget reached. Use local mode.")
            calls = await provider.step(brief, feedback)
        else:
            calls = [
                Call(
                    name,
                    {
                        "dimension": (
                            ("ac" if intent.scenario.ac else "battery") if adaptive else intent.axis
                        )
                    }
                    if name == "compare_scenarios"
                    else {},
                )
                for name in intent.calls
            ]
        if not calls:
            break
        if len(results) + len(calls) > settings.copilot_max_tool_calls:
            raise CloudError(429, "Too many tool calls. Narrow your question.")
        feedback = []
        for call in calls:
            if await disconnected():
                raise CloudError(499, "Request cancelled.")
            name = call.name
            if name not in TOOLS or name in results:
                raise CloudError(422, "Unknown or repeated tool request.")
            args = TOOLS[name].schema.model_validate(call.args)
            if name not in intent.calls and name not in (
                "get_household",
                "predict_household_demand",
                "get_weather_forecast",
            ):
                raise CloudError(403, "Tool outside this investigation.")
            task = intent
            if name == "compare_scenarios":
                if adaptive:
                    if "simulate_outage" not in results or args.dimension not in ("battery", "ac"):
                        raise CloudError(422, "Check the current backup before comparing options.")
                    current = results["simulate_outage"]["capacity_kwh"]
                    if args.dimension == "ac" and intent.scenario.ac:
                        task = replace(
                            intent, axis="ac", values=[intent.scenario.ac, intent.scenario.ac - 1]
                        )
                    else:
                        other = min(250, current + 5)
                        if other == current:
                            other = current - 5
                        task = replace(intent, axis="battery", values=[current, other])
                elif args.dimension != intent.axis:
                    raise CloudError(422, "Choose a single comparison.")
            row = await dispatch(name, science, task, account, results)
            results[name] = row
            progress.append(TOOLS[name].completed)
            # Closed, nonnumeric feedback. Never relay record fields, user values or strings.
            feedback.append(
                (
                    call,
                    {
                        "completed": True,
                        "kind": name,
                        "shortfall": row.get("unmet_kwh", 0) > 1e-6,
                        "high_load": bool(intent.scenario.ac),
                    },
                )
            )
        if set(intent.calls) <= results.keys():
            break
    if not set(intent.calls) <= results.keys():
        raise CloudError(
            422, "The model did not complete the requested calculation. Try local mode."
        )
    if "replan_energy" in results and results["replan_energy"]["starts_at"] <= datetime.now(
        KARACHI
    ):
        raise CloudError(409, "The interval changed. Confirm your charge again.")
    return intent, {
        "answer": explanation(results, intent.language, "explain" in intent.goals),
        "language": intent.language,
        "progress": progress,
        "results": results,
        "scenario": intent.scenario.model_dump(),
        "generated_at": datetime.now(KARACHI),
    }
