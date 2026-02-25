import socket

def listen_on_8898():
    server_socket = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server_socket.bind(('0.0.0.0', 8898))
    server_socket.listen(5)
    server_socket.settimeout(30)
    
    print("Listening on port 8898... (Waiting for datalogger connection)")
    try:
        client_socket, addr = server_socket.accept()
        print(f"Connected by {addr}")
        while True:
            data = client_socket.recv(1024)
            if not data:
                break
            print(f"Received: {data.hex()}")
    except socket.timeout:
        print("Timeout! No connection received on 8898.")
    except Exception as e:
        print(f"Error: {e}")
    finally:
        server_socket.close()

if __name__ == "__main__":
    listen_on_8898()
