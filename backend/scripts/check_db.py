import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/

import sqlite3
from datetime import date, timedelta
import config

conn = sqlite3.connect('solar.db')
conn.row_factory = sqlite3.Row
cur = conn.cursor()

cur.execute("SELECT COUNT(*) as c FROM telemetria_solar")
print("registros:", cur.fetchone()["c"])

cur.execute("SELECT MIN(date(timestamp)), MAX(date(timestamp)) FROM telemetria_solar")
row = cur.fetchone()
print("range:", row[0], "ate", row[1])

start_str = getattr(config, 'SYSTEM_START_DATE', None)
print("SYSTEM_START_DATE:", start_str)

yesterday = date.today() - timedelta(days=1)
cur.execute("""
    SELECT date(timestamp) AS dia, MAX(e_dia) AS kwh_dia
    FROM telemetria_solar
    WHERE date(timestamp) >= ? AND date(timestamp) <= ?
    GROUP BY date(timestamp)
    HAVING MAX(e_dia) > 0
    ORDER BY dia
""", (start_str, yesterday.isoformat()))
rows = cur.fetchall()
print("dias com geracao:", len(rows))
for r in rows[:5]:
    print(" ", dict(r))

conn.close()
