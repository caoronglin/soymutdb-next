"""`/families/compare` must not be captured by `/families/{family_id}`.

FastAPI matches routes in declaration order, so a literal path registered after
a parameterised sibling is unreachable: the request became
`family_id="compare"`, failed integer validation, and answered 422 instead of
comparing anything. The order is asserted directly because it is the defect —
a 200 alone would not catch a regression that registers the literal first by
accident and then re-registers it later.
"""

from __future__ import annotations

import pytest
from fastapi.routing import APIRoute

from app.api.v1.comparative import router as comparative_router
from app.models.content import ReleaseStatus

pytestmark = pytest.mark.asyncio


def _paths() -> list[str]:
    return [getattr(route, "path", "") for route in comparative_router.routes]


def test_literal_compare_route_precedes_the_parameterised_family_route() -> None:
    paths = _paths()
    literal = paths.index("/comparative/families/compare")
    parameterised = paths.index("/comparative/families/{family_id}")
    assert literal < parameterised, (
        "/families/compare is declared after /families/{family_id}, so FastAPI "
        "will route it to the parameterised handler and validate "
        "family_id='compare' as an integer"
    )


def test_compare_declares_the_parameters_its_handler_reads() -> None:
    """The handler reads left/right; a 422 must name those, not family_id."""
    compare = next(
        route
        for route in comparative_router.routes
        if isinstance(route, APIRoute) and route.path == "/comparative/families/compare"
    )
    names = {param.name for param in compare.dependant.query_params}
    assert {"left", "right"} <= names
    assert "family_id" not in names


async def test_compare_answers_200_instead_of_a_family_id_422(db_session, client) -> None:
    """The literal route must answer with a comparison, not a validation error.

    This is the user-visible half of the ordering defect: the request used to
    come back 422 because `family_id="compare"` failed integer validation.
    """
    from tests.test_comparative_service import _family, _scope

    scope = await _scope(db_session)
    left = await _family(db_session, scope, assembly=scope.assemblies["v4"], external_id="RT1")
    right = await _family(db_session, scope, assembly=scope.assemblies["v4"], external_id="RT2")
    # A draft release is deliberately not resolvable by id; publish the fixture
    # so the request reaches the comparison instead of stopping at the gate.
    scope.release.status = ReleaseStatus.PUBLISHED
    await db_session.flush()

    # Pin the fixture release explicitly: the endpoint otherwise resolves the
    # active release, and this database has none.
    response = await client.get(
        "/api/v1/comparative/families/compare",
        params={"left": left.id, "right": right.id, "release_id": scope.release.id},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    # Whatever the member sets are, the answer is a comparison document.
    assert {"left", "right"} <= set(body) or "left_family" in body
