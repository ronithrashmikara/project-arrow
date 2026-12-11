"""Anonymisation pipeline for the national dashboard.

Provides pseudonymisation and k-anonymity suppression shared by analytics
and policy services.
"""

from .pipeline import K_MIN, is_suppressed, pseudonymise

__all__ = ["K_MIN", "is_suppressed", "pseudonymise"]
