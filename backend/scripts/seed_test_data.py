import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # backend/

import sqlite3
import random
from datetime import datetime, timedelta

from config import DB_PATH

def seed_data():
    if not os.path.exists(DB_PATH):
        print(f"Erro: {DB_PATH} não encontrado. Execute setup_db.py primeiro.")
        return

    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Limpar dados antigos de hoje para não duplicar se rodar de novo
    today_str = datetime.now().strftime("%Y-%m-%d")
    cursor.execute("DELETE FROM telemetria_solar WHERE timestamp LIKE ?", (f"{today_str}%",))

    print(f"Gerando dados de teste para {today_str}...")

    # Gerar dados a cada 5 minutos das 06:00 até as 18:30 (simulação de dia completo)
    start_time = datetime.now().replace(hour=6, minute=0, second=0, microsecond=0)
    end_time = datetime.now().replace(hour=18, minute=30, second=0, microsecond=0)
    
    records = []
    e_dia_acumulado = 0.0
    energy_total_base = 1500.0

    current_iter = start_time
    while current_iter <= end_time:
        # Simulação de curva senoidal simples para potência (pico ao meio dia)
        hour_val = current_iter.hour + current_iter.minute / 60.0
        
        if 6 <= hour_val <= 18:
            # Seno de 0 a PI (06:00 a 18:00)
            factor = random.uniform(0.8, 1.1) * (max(0, (-( (hour_val - 12)**2 ) / 36) + 1))
            p_total = int(8000 * factor)
        else:
            p_total = 0

        # Divisão entre PV1 e PV2 (proporcional com leve variação randômica)
        p_pv1 = int(p_total * 0.51 + random.randint(-50, 50)) if p_total > 0 else 0
        p_pv2 = int(p_total * 0.49 + random.randint(-50, 50)) if p_total > 0 else 0
        
        # Tensões DC típicas (300V - 450V)
        v_pv1 = 350.0 + random.uniform(-10, 10) if p_total > 0 else 0
        v_pv2 = 345.0 + random.uniform(-10, 10) if p_total > 0 else 0
        
        # Correntes calculadas (I = P / V)
        i_pv1 = round(p_pv1 / v_pv1, 2) if v_pv1 > 0 else 0
        i_pv2 = round(p_pv2 / v_pv2, 2) if v_pv2 > 0 else 0

        # AC Médio (220V - 235V)
        v_l1 = 225.0 + random.uniform(-2, 2)
        v_l2 = 226.0 + random.uniform(-2, 2)
        v_l3 = 224.5 + random.uniform(-2, 2)
        
        # Corrente AC total (P = V * I * sqrt(3) * PF -> I_fase = P / (3 * V_fase * PF))
        i_fase = round(p_total / (3 * 225 * 0.99), 2) if p_total > 0 else 0
        
        # Acumuladores
        # 5 minutos = 1/12 de hora. Potência em W para kWh: P / (1000 * 12)
        e_dia_acumulado += p_total / (1000.0 * 12.0)
        
        # Temperatura sobe com a potência
        temp = 30.0 + (p_total / 8000.0) * 25.0 + random.uniform(0, 5)

        records.append((
            current_iter.strftime("%Y-%m-%d %H:%M:%S"),
            v_pv1, i_pv1, p_pv1,
            v_pv2, i_pv2, p_pv2,
            v_l1, v_l2, v_l3,
            i_fase, i_fase, i_fase,
            60.0 + random.uniform(-0.05, 0.05),
            p_total,
            0.99,
            round(e_dia_acumulado, 2),
            round(energy_total_base + e_dia_acumulado, 1),
            round(temp, 1),
            1 if p_total > 0 else 0
        ))
        
        current_iter += timedelta(minutes=5)

    cursor.executemany("""
        INSERT INTO telemetria_solar (
            timestamp, v_pv1, i_pv1, p_pv1, v_pv2, i_pv2, p_pv2,
            v_l1, v_l2, v_l3, i_l1, i_l2, i_l3, f_grid, p_ativa_total,
            fator_potencia, e_dia, e_total, temp_inversor, status_code
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    """, records)

    conn.commit()
    conn.close()
    print(f"Sucesso! {len(records)} registros inseridos.")

if __name__ == "__main__":
    seed_data()
