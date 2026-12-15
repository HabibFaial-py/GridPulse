"""Public response contracts for the weather and energy analysis endpoints."""

from datetime import date as CalendarDate
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, Field

from gridpulse.domain.energy import Fraction, ProfileKind
from gridpulse.forecasting.planning import LoadInput, RiskInput
from gridpulse.forecasting.weather import WeatherHour
from gridpulse.optimization.models import DispatchPlan

HalfHours = Annotated[list[float], Field(min_length=48, max_length=48)]
Boundaries = Annotated[list[Fraction], Field(min_length=49, max_length=49)]


class WeatherProfile(BaseModel):
    temperature_c: HalfHours
    cloud_percent: HalfHours
    wind_ms: HalfHours
    cell_temperature_c: HalfHours
    poa_w_m2: HalfHours
    hourly: list[WeatherHour]


class DemandResult(BaseModel):
    date: CalendarDate
    source: Literal["manual", "PRECON"]
    fallback: bool
    kw: HalfHours
    daily_kwh: float
    peak_kw: float
    lower_kw: HalfHours | None = None
    upper_kw: HalfHours | None = None
    version: str | None = None
    model: str | None = None
    assumption: str


class ForecastResult(BaseModel):
    demand: DemandResult | None = None
    peak_slots: list[int]
    mode: ProfileKind
    status: Literal["live", "cached", "stale", "synthetic"]
    source: str
    latitude: float
    longitude: float
    valid_from: AwareDatetime
    valid_until: AwareDatetime
    retrieved_at: AwareDatetime | None
    age_seconds: int | None
    solar_kw: HalfHours
    daily_kwh: float
    peak_kw: float
    peak_start: AwareDatetime | None
    essential_kw: HalfHours
    fixed_kw: HalfHours
    weather: WeatherProfile | None
    assumptions: str
    warnings: list[str]


class ScenarioMetrics(BaseModel):
    cost: list[float]
    essential_unserved_kwh: list[float]
    unserved_kwh: list[float]
    terminal_kwh: list[float]
    missed_minutes: list[float]
    failed_cycles: list[int]
    battery_throughput_kwh: list[float]
    peak_import_kwh: list[float]
    reserve_shortfall: list[bool]
    minimum_soc: list[bool]


class RiskSummary(BaseModel):
    reliability: Fraction
    sampling_interval: tuple[Fraction, Fraction]
    reserve_shortfall_probability: Fraction
    minimum_soc_probability: Fraction
    expected_essential_unserved_kwh: float
    expected_unserved_kwh: float
    expected_cost: float
    cost_percentiles: tuple[float, float, float]
    soc_percentiles: tuple[Boundaries, Boundaries, Boundaries]
    terminal_kwh: float
    expected_minimum_soc: Fraction
    battery_throughput_kwh: float
    peak_import_kwh: float
    missed_appliance_minutes: float
    failed_cycle_probability: Fraction
    elapsed_ms: float
    scenarios: ScenarioMetrics


class ReserveCandidate(BaseModel):
    reserve_soc: Fraction
    reliability: Fraction
    expected_cost: float
    reserve_event: Fraction
    expected_minimum_soc: Fraction
    terminal_kwh: float


class Recommendation(ReserveCandidate):
    target_met: bool
    cost_delta: float
    reliability_delta: float
    messages: list[str]


class CandidateFailure(BaseModel):
    reserve_soc: Fraction
    reason: str


class Comparison(BaseModel):
    deterministic_baseline_cost: float
    deterministic_cost_difference: float
    expected_cost_difference: float
    deterministic_comparable: bool
    stochastic_comparable: bool


class AnalysisResult(BaseModel):
    forecast: ForecastResult
    plan: DispatchPlan
    risk_inputs: RiskInput
    load_inputs: LoadInput
    scheduled_outage_slots: list[int]
    simulation_assumptions: list[str]
    optimized: RiskSummary
    baseline: RiskSummary
    candidates: list[ReserveCandidate]
    candidate_failures: list[CandidateFailure]
    recommendation: Recommendation
    comparison: Comparison
    simulation_ms: float
    analysis_ms: float
