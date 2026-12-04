"""HTTP API for saved pathway scenarios."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response

from .scenario_repository import (
    ScenarioRepository,
    ScenarioStoreError,
    get_scenario_repository,
)
from .scenario_schemas import Scenario, ScenarioCreate, ScenarioUpdate

router = APIRouter(prefix="/policy/scenarios", tags=["scenarios"])


@router.get("")
def list_scenarios(
    repository: ScenarioRepository = Depends(get_scenario_repository),
) -> list[Scenario]:
    """Saved pathway scenarios, oldest first."""
    try:
        return repository.list()
    except ScenarioStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.post("", status_code=201)
def create_scenario(
    data: ScenarioCreate,
    repository: ScenarioRepository = Depends(get_scenario_repository),
) -> Scenario:
    """Create a saved pathway scenario."""
    try:
        return repository.create(data)
    except ScenarioStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.put("/{scenario_id}")
def update_scenario(
    scenario_id: str,
    data: ScenarioUpdate,
    repository: ScenarioRepository = Depends(get_scenario_repository),
) -> Scenario:
    """Update the fields provided for a saved scenario."""
    try:
        scenario = repository.update(scenario_id, data)
    except ScenarioStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    if scenario is None:
        raise HTTPException(status_code=404, detail=f"Scenario '{scenario_id}' not found.")
    return scenario


@router.delete("/{scenario_id}", status_code=204)
def delete_scenario(
    scenario_id: str,
    repository: ScenarioRepository = Depends(get_scenario_repository),
) -> Response:
    """Delete a saved scenario."""
    try:
        removed = repository.remove(scenario_id)
    except ScenarioStoreError as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    if not removed:
        raise HTTPException(status_code=404, detail=f"Scenario '{scenario_id}' not found.")
    return Response(status_code=204)
