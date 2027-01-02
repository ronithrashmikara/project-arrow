"""Database-free authorization contract regression tests."""
import unittest
from unittest.mock import patch
from app.auth.endpoint_policy import (
    ADMIN_ROUTES, PUBLIC_GET, SHARED_ROUTES,
    known_protected_request, permits, public_request, session_request, enforce_endpoint,
)
from app.auth.authentication import auth_mode

ROLES = ("ADMIN", "OWNER", "REPRESENTATIVE", "VERIFIER", "POLICY_ANALYST", "RESEARCHER")


class EndpointPolicyTests(unittest.TestCase):
    def test_admin_explicit_allowlist_and_mfa(self):
        for method, template in ADMIN_ROUTES:
            path = template
            with self.subTest(method=method, path=path):
                self.assertTrue(permits("ADMIN", "aal2", method, path))
                self.assertFalse(permits("ADMIN", "aal1", method, path))

    def test_other_roles_only_get_explicit_shared_routes(self):
        for method, template in ADMIN_ROUTES:
            path = template
            for role in ROLES[1:]:
                with self.subTest(role=role, method=method, path=path):
                    self.assertEqual(permits(role, "aal1", method, path),
                                     role in SHARED_ROUTES.get((method, path), ()))

    def test_unknown_routes_and_methods_denied(self):
        for role in (*ROLES, "UNKNOWN", None):
            for method, path in (("GET", "/future"), ("DELETE", "/admin/hotels/42"),
                                 ("GET", "/ghg/calculate"), ("OPTIONS", "/admin/users"),
                                 ("PATCH", "/admin/hotels/42/status/extra")):
                with self.subTest(role=role, method=method, path=path):
                    self.assertFalse(permits(role, "aal2", method, path))
                    self.assertFalse(known_protected_request(method, path))

    def test_public_and_session_are_method_limited(self):
        for path in PUBLIC_GET:
            self.assertTrue(public_request("GET", path))
            for method in ("POST", "PATCH", "DELETE", "OPTIONS"):
                self.assertFalse(public_request(method, path))
        self.assertTrue(session_request("GET", "/auth/session"))
        self.assertFalse(session_request("POST", "/auth/session"))
        self.assertFalse(public_request("GET", "/auth/session"))

    def test_new_static_route_cannot_inherit_parameterized_permission(self):
        from fastapi import APIRouter, Depends, FastAPI, Request
        from fastapi.testclient import TestClient
        from app.auth.authentication import Identity
        app = FastAPI(dependencies=[Depends(enforce_endpoint)])
        router = APIRouter(prefix="/factors")

        @router.get("/future")
        def future():
            return {}

        @router.get("/{factor_id}")
        def factor(factor_id: int):
            return {}

        app.include_router(router)

        @app.middleware("http")
        async def test_policy(request: Request, call_next):
            request.state.arrow_auth_mode = "supabase"
            request.state.assignment = {"role": "ADMIN"}
            request.state.identity = Identity("test-user", "aal2")
            return await call_next(request)

        client = TestClient(app)
        self.assertEqual(client.get("/factors/future").status_code, 403)
        self.assertEqual(client.get("/factors/42").status_code, 200)
        self.assertEqual(client.get("/factors/42/extra").status_code, 404)

    def test_missing_mode_is_not_prototype(self):
        with patch.dict("os.environ", {}, clear=True):
            self.assertEqual(auth_mode(), "")
        with patch.dict("os.environ", {"ARROW_AUTH_MODE": "prototype"}):
            self.assertEqual(auth_mode(), "prototype")
