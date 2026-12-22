import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))  # backend/

import time
from pysolarmanv5 import PySolarmanV5

__test__ = False  # fala com o inversor de verdade: o pytest não pode rodar

def test():
    ip = "192.168.3.7"
    sn = 2918759510
    port = 8899
    
    for slave_id in [0, 1]:
        print(f"\n--- Testing Slave ID: {slave_id} ---")
        try:
            modbus = PySolarmanV5(ip, sn, port=port, mb_slave_id=slave_id, verbose=False, auto_reconnect=False, socket_timeout=5)
            # Tenta HOLDING (0x03)
            print(f"[{slave_id}] Tentando read_holding_registers (0x03) no reg 59...")
            res = modbus.read_holding_registers(59, 1)
            print(f"[{slave_id}] SUCESSO! Holding: {res}")
            modbus.disconnect()
            return slave_id
        except Exception as e:
            print(f"[{slave_id}] Falhou Holding: {e}")

        try:
            modbus = PySolarmanV5(ip, sn, port=port, mb_slave_id=slave_id, verbose=False, auto_reconnect=False, socket_timeout=5)
            # Tenta INPUT (0x04)
            print(f"[{slave_id}] Tentando read_input_registers (0x04) no reg 59...")
            res = modbus.read_input_registers(59, 1)
            print(f"[{slave_id}] SUCESSO! Input: {res}")
            modbus.disconnect()
            return slave_id
        except Exception as e:
            print(f"[{slave_id}] Falhou Input: {e}")
        time.sleep(1)

if __name__ == "__main__":
    test()
