import sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))  # backend/

import time
from pysolarmanv5 import PySolarmanV5

__test__ = False  # fala com o inversor de verdade: o pytest não pode rodar

def test_aggressive():
    ip = "192.168.3.7"
    sn = 2918759510
    port = 8899
    
    for slave_id in [0, 1]:
        print(f"\n=== Testing Slave ID {slave_id} ===")
        try:
            modbus = PySolarmanV5(ip, sn, port=port, mb_slave_id=slave_id, verbose=False, auto_reconnect=False, socket_timeout=10)
            
            # Tenta ler registrador 0 (Holding)
            print(f"[{slave_id}] Register 0 (Holding)...")
            try:
                print(f"Result: {modbus.read_holding_registers(0, 1)}")
            except Exception as e:
                print(f"Failed: {e}")

            # Tenta ler registrador 0 (Input)
            print(f"[{slave_id}] Register 0 (Input)...")
            try:
                print(f"Result: {modbus.read_input_registers(0, 1)}")
            except Exception as e:
                print(f"Failed: {e}")

            modbus.disconnect()
        except Exception as e:
            print(f"Global error on ID {slave_id}: {e}")
        time.sleep(2)

if __name__ == "__main__":
    ip = "192.168.3.7"
    sn = 2918759510
    slave_id = 1
    port = 8899
    
    try:
        modbus = PySolarmanV5(ip, sn, port=port, mb_slave_id=slave_id, verbose=False, auto_reconnect=False, socket_timeout=10)
        
        # Test range A (Holding)
        print("Testing Range A (58, 33) Holding...")
        res = modbus.read_holding_registers(58, 33)
        print(f"SUCCESS A: {res}")
        
        # Test range B (584, 6) Holding...
        print("Testing Range B (584, 6) Holding...")
        res = modbus.read_holding_registers(584, 6)
        print(f"SUCCESS B: {res}")
        
        # Test range C (598, 18) Holding...
        print("Testing Range C (598, 18) Holding...")
        res = modbus.read_holding_registers(598, 18)
        print(f"SUCCESS C: {res}")
        
    except Exception as e:
        print(f"FAILED: {e}")
