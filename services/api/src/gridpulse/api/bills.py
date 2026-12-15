"""Store only confirmed structured bill fields through authenticated RLS."""

from datetime import date
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Response
from pydantic import Field, model_validator

from gridpulse.api.accounts import Account, first
from gridpulse.domain.energy import EnergyModel
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1/account/bills", tags=["Electricity bills"])
Units = Annotated[float, Field(ge=0, le=100_000_000)]
Money = Annotated[float, Field(ge=-100_000_000, le=100_000_000)]
Month = Annotated[str, Field(pattern=r"^20[0-9]{2}-(0[1-9]|1[0-2])$")]
CalendarDate = Annotated[date, Field(strict=False)]


class PrintedUsage(EnergyModel):
    month: Month
    units: Units


class Bill(EnergyModel):
    installation_id: Annotated[UUID, Field(strict=False)] | None = None
    provider: Literal["K-Electric", "LESCO", "IESCO", "MEPCO", "Other"]
    billing_month: Month
    period_start: CalendarDate | None = None
    period_end: CalendarDate | None = None
    due_date: CalendarDate | None = None
    tariff_category: Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9()/ -]{0,19}$")] | None = None
    sanctioned_kw: Annotated[float, Field(gt=0, le=10000)] | None = None
    multiplier: Annotated[float, Field(gt=0, le=10000)] | None = None
    total_units: Units
    peak_units: Units | None = None
    off_peak_units: Units | None = None
    import_units: Units | None = None
    export_units: Units | None = None
    current_reading: Units | None = None
    previous_reading: Units | None = None
    energy_charges: Money | None = None
    fixed_charges: Money | None = None
    taxes: Money | None = None
    surcharges: Money | None = None
    fuel_adjustment: Money | None = None
    arrears: Money | None = None
    total_payable: Money | None = None
    currency: Literal["PKR"] = "PKR"
    source: Literal["manual", "scan"] = "manual"
    printed_history: list[PrintedUsage] = Field(default_factory=list, max_length=13)

    @model_validator(mode="after")
    def dates_and_history(self) -> Self:
        if self.period_start and self.period_end and self.period_start >= self.period_end:
            raise ValueError("Billing period end must follow its start")
        if self.period_end and self.due_date and self.due_date < self.period_end:
            raise ValueError("Due date cannot precede the billing period end")
        months = [item.month for item in self.printed_history]
        if len(set(months)) != len(months) or any(m >= self.billing_month for m in months):
            raise ValueError("Printed usage must use distinct months before the bill month")
        return self


async def check_installation(account: Account, bill: Bill):
    if bill.installation_id:
        repo, token, user = account
        first(
            await repo.data(
                "household_installations",
                token=token,
                params={
                    "id": f"eq.{bill.installation_id}",
                    "owner_id": f"eq.{user}",
                    "select": "id",
                },
            )
        )


@router.get("")
async def list_bills(account: Account, offset: Annotated[int, Field(ge=0, le=10000)] = 0):
    repo, token, user = account
    return await repo.data(
        "electricity_bills",
        token=token,
        params={
            "owner_id": f"eq.{user}",
            "order": "billing_month.desc,id.asc",
            "select": "id," + ",".join(Bill.model_fields),
            "limit": 120,
            "offset": offset,
        },
    )


async def write(bill: Bill, account: Account, bill_id: UUID | None = None):
    await check_installation(account, bill)
    repo, token, user = account
    try:
        return first(
            await repo.data(
                "electricity_bills",
                token=token,
                method="PATCH" if bill_id else "POST",
                params={"id": f"eq.{bill_id}", "owner_id": f"eq.{user}"} if bill_id else None,
                body=bill.model_dump(mode="json"),
            )
        )
    except CloudError as exc:
        if exc.status == 409:
            raise CloudError(
                409, "A bill already exists for this provider, home and month."
            ) from None
        raise


@router.post("", status_code=201)
async def create_bill(bill: Bill, account: Account):
    return await write(bill, account)


@router.patch("/{bill_id}")
async def update_bill(bill_id: UUID, bill: Bill, account: Account):
    return await write(bill, account, bill_id)


@router.delete("/{bill_id}", status_code=204)
async def delete_bill(bill_id: UUID, account: Account):
    repo, token, user = account
    first(
        await repo.data(
            "electricity_bills",
            token=token,
            method="DELETE",
            params={
                "id": f"eq.{bill_id}",
                "owner_id": f"eq.{user}",
            },
        )
    )
    return Response(status_code=204)
