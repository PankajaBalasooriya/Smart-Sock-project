# Improved server.py with better error handling and reconnection logic
from flask import Flask, jsonify, request, send_from_directory
from flask_socketio import SocketIO
from flask_cors import CORS
import threading
import time
import serial
import json
import serial.tools.list_ports
from datetime import datetime

app = Flask(__name__, static_folder='../frontend/build', static_url_path='')
CORS(app)
socketio = SocketIO(app, cors_allowed_origins="*", ping_timeout=60, ping_interval=25)

# Initialize sensor data with timestamps
sensor_data = {
    f"sensor_{i}": 0 for i in range(1, 31)
}
sensor_metadata = {
    "last_update": None,
    "update_count": 0,
    "error_count": 0
}

# Arduino connection status
arduino_status = {
    "connected": False,
    "message": "Arduino not connected",
    "port": "",
    "last_data_time": None
}

# Global variables
ser = None
read_thread = None
stop_thread = False
connection_lock = threading.Lock()

def get_available_ports():
    """Get list of available serial ports with better filtering"""
    ports = []
    for port in serial.tools.list_ports.comports():
        # Filter out Bluetooth ports and other non-Arduino devices
        if 'Bluetooth' not in port.description:
            ports.append({
                "device": port.device,
                "description": port.description,
                "hwid": port.hwid
            })
    return ports

def validate_sensor_data(data):
    """Validate incoming sensor data"""
    if not isinstance(data, dict):
        return False
    
    # Check if we have sensor data (ignoring status messages)
    sensor_keys = [k for k in data.keys() if k.startswith('sensor_')]
    if not sensor_keys:
        return True  # Status message, not sensor data
    
    # Validate sensor values
    for key, value in data.items():
        if key.startswith('sensor_'):
            if not isinstance(value, (int, float)) or value < 0 or value > 100:
                return False
    
    return True

def read_arduino_data(port, baud_rate=115200):
    """Read data from Arduino with improved error handling"""
    global sensor_data, arduino_status, ser, stop_thread, sensor_metadata
    
    retry_count = 0
    max_retries = 3
    
    while retry_count < max_retries and not stop_thread:
        try:
            with connection_lock:
                ser = serial.Serial(port, baud_rate, timeout=1)
            
            print(f"✅ Connected to Arduino on {port} @ {baud_rate} baud")
            
            # Update connection status
            arduino_status = {
                "connected": True,
                "message": f"Connected to Arduino on {port}",
                "port": port,
                "last_data_time": datetime.now().isoformat()
            }
            socketio.emit('arduino_status', arduino_status)
            
            time.sleep(2)  # Wait for Arduino to stabilize
            
            # Reset retry count on successful connection
            retry_count = 0
            consecutive_errors = 0
            max_consecutive_errors = 10
            
            # Main reading loop
            while not stop_thread:
                try:
                    if ser.in_waiting > 0:
                        line = ser.readline().decode('utf-8', errors='ignore').strip()
                        
                        # Skip empty lines
                        if not line:
                            continue
                        
                        if line:
                            try:
                                arduino_data = json.loads(line)
                                
                                # Validate data
                                if not validate_sensor_data(arduino_data):
                                    print(f"Invalid sensor data received: {line}")
                                    sensor_metadata["error_count"] += 1
                                    continue
                                
                                # Update sensor data only for sensor keys
                                updated = False
                                for key, value in arduino_data.items():
                                    if key.startswith('sensor_') and key in sensor_data:
                                        sensor_data[key] = value
                                        updated = True
                                
                                if updated:
                                    # Update metadata
                                    sensor_metadata["last_update"] = datetime.now().isoformat()
                                    sensor_metadata["update_count"] += 1
                                    arduino_status["last_data_time"] = sensor_metadata["last_update"]
                                    
                                    # Emit the updated data
                                    socketio.emit('sensor_update', sensor_data)
                                    
                                    # Reset error counter
                                    consecutive_errors = 0
                                else:
                                    # Handle status messages (ready, pong, etc.)
                                    if 'status' in arduino_data:
                                        print(f"📡 Arduino: {arduino_data.get('status', 'unknown')} "
                                              f"({arduino_data.get('sensors', 'N/A')} sensors @ "
                                              f"{arduino_data.get('rate', 'N/A')} Hz)")
                                
                            except json.JSONDecodeError as e:
                                consecutive_errors += 1
                                sensor_metadata["error_count"] += 1
                                print(f"JSON decode error: {e}, line: {line}")
                                
                                if consecutive_errors >= max_consecutive_errors:
                                    print("Too many consecutive errors, reconnecting...")
                                    break
                    
                    time.sleep(0.01)  # Short sleep to prevent CPU spinning
                    
                except serial.SerialException as e:
                    print(f"Serial error during read: {e}")
                    break
                except Exception as e:
                    print(f"Unexpected error: {e}")
                    consecutive_errors += 1
                    if consecutive_errors >= max_consecutive_errors:
                        break
            
            # If we broke out of the loop due to errors, try to reconnect
            if not stop_thread and consecutive_errors >= max_consecutive_errors:
                retry_count += 1
                print(f"Reconnection attempt {retry_count}/{max_retries}")
                time.sleep(2)
                continue
            else:
                break
                
        except serial.SerialException as e:
            retry_count += 1
            error_msg = f"Connection failed (attempt {retry_count}/{max_retries}): {str(e)}"
            print(error_msg)
            
            arduino_status = {
                "connected": False,
                "message": error_msg,
                "port": port,
                "last_data_time": None
            }
            socketio.emit('arduino_status', arduino_status)
            
            if retry_count < max_retries:
                time.sleep(2)
            else:
                break
        
        finally:
            # Clean up
            if ser and ser.is_open:
                with connection_lock:
                    ser.close()
    
    # Final status update
    arduino_status["connected"] = False
    arduino_status["message"] = "Arduino disconnected" if stop_thread else "Connection failed"
    arduino_status["last_data_time"] = None
    socketio.emit('arduino_status', arduino_status)

@app.route('/api/ports', methods=['GET'])
def list_ports():
    """List available serial ports"""
    return jsonify(get_available_ports())

@app.route('/api/connect', methods=['POST'])
def connect_to_port():
    """Connect to a specific port"""
    global read_thread, stop_thread
    
    data = request.json
    port = data.get('port')
    
    if not port:
        return jsonify({"success": False, "message": "No port specified"}), 400
    
    # Verify port exists
    available_ports = [p['device'] for p in get_available_ports()]
    if port not in available_ports:
        return jsonify({"success": False, "message": "Port not available"}), 400
    
    # Stop any existing thread
    disconnect_from_port()
    
    # Start new thread
    stop_thread = False
    read_thread = threading.Thread(target=read_arduino_data, args=(port,), daemon=True)
    read_thread.start()
    
    return jsonify({"success": True, "message": f"Connecting to {port}..."})

@app.route('/api/disconnect', methods=['POST'])
def disconnect_from_port():
    """Disconnect from current port"""
    global ser, read_thread, stop_thread, arduino_status
    
    stop_thread = True
    
    # Close serial connection
    if ser and ser.is_open:
        with connection_lock:
            try:
                ser.close()
            except Exception as e:
                print(f"Error closing serial port: {e}")
    
    # Wait for thread to end
    if read_thread and read_thread.is_alive():
        read_thread.join(timeout=2.0)
    
    # Update status
    arduino_status = {
        "connected": False,
        "message": "Disconnected",
        "port": "",
        "last_data_time": None
    }
    socketio.emit('arduino_status', arduino_status)
    
    return jsonify({"success": True, "message": "Disconnected"})

@app.route('/api/sensors', methods=['GET'])
def get_sensors():
    """Get current sensor data and status"""
    return jsonify({
        "sensor_data": sensor_data,
        "arduino_status": arduino_status,
        "metadata": sensor_metadata
    })

@app.route('/api/status', methods=['GET'])
def get_status():
    """Get Arduino connection status"""
    return jsonify(arduino_status)

@app.route('/api/metadata', methods=['GET'])
def get_metadata():
    """Get sensor metadata"""
    return jsonify(sensor_metadata)

@app.route('/', methods=['GET'])
def serve():
    """Serve frontend"""
    return send_from_directory(app.static_folder, 'index.html')

@socketio.on('connect')
def handle_connect():
    """Handle new WebSocket connections"""
    print('Client connected')
    socketio.emit('sensor_update', sensor_data, to=request.sid)
    socketio.emit('arduino_status', arduino_status, to=request.sid)

@socketio.on('disconnect')
def handle_disconnect():
    """Handle WebSocket disconnections"""
    print('Client disconnected')

@socketio.on('ping_arduino')
def handle_ping():
    """Allow client to ping Arduino"""
    if ser and ser.is_open:
        try:
            with connection_lock:
                ser.write(b'PING\n')
        except Exception as e:
            print(f"Error pinging Arduino: {e}")

if __name__ == '__main__':
    socketio.run(app, debug=True, port=5000, allow_unsafe_werkzeug=True)