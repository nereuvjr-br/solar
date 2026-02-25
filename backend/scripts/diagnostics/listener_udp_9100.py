import socket

def listen_udp_9100():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(('0.0.0.0', 9100))
    sock.settimeout(30)
    
    print("Listening on UDP port 9100... (Waiting for datalogger data)")
    try:
        while True:
            data, addr = sock.recvfrom(1024)
            print(f"Received data from {addr}: {data.hex()}")
    except socket.timeout:
        print("Timeout! No UDP data received on 9100.")
    except Exception as e:
        print(f"Error: {e}")
    finally:
        sock.close()

if __name__ == "__main__":
    listen_udp_9100()
