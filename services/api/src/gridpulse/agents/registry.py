from dataclasses import dataclass

from gridpulse.agents.schemas import Compare, Empty
from gridpulse.domain.energy import EnergyModel


@dataclass(frozen=True)
class Tool:
    description: str
    completed: str
    schema: type[EnergyModel] = Empty


TOOLS = {
    "get_investment_benchmark": Tool(
        "Read the published fictional-household benchmark.", "Historical benchmark retrieved"
    ),
    "get_household": Tool(
        "Inspect selected equipment and charge assumptions.", "Equipment checked"
    ),
    "get_weather_forecast": Tool("Read weather and solar forecast.", "Forecast retrieved"),
    "predict_household_demand": Tool("Estimate daily electricity use.", "Demand estimated"),
    "optimize_energy_plan": Tool(
        "Schedule daily appliances and compute grid cost.", "Daily plan calculated"
    ),
    "simulate_outage": Tool("Test backup for a single interruption.", "Outage simulated"),
    "compare_scenarios": Tool(
        "Compare options on one axis. Window compares first appliance times.",
        "Scenarios compared",
        Compare,
    ),
    "replan_energy": Tool(
        "Replan from a confirmed charge for the rest of today.", "Remaining day recalculated"
    ),
    "get_analysis_history": Tool("Summarize recent saved analyses.", "History checked"),
    "propose_plan": Tool(
        "Prepare a temporary review after a plan calculation.", "Proposal prepared"
    ),
}
