"""CLI script to reset and seed the four Khata Munshi DynamoDB tables."""

import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "backend"))

from shared.seed_data import seed_all  # noqa: E402


if __name__ == "__main__":
    result = seed_all()
    print(f"Seeded {result['customers']} customers and {result['entries']} entries.")
