import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/

import db
import json

try:
    configs = db.obter_configs()
    print("--- Database Configurations ---")
    print(json.dumps(configs, indent=2))
except Exception as e:
    print(f"Error reading DB: {e}")
