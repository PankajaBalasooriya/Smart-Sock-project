// Improved App.js with better error handling and UX
import React, { useState, useEffect, useCallback, useRef } from 'react';
import './App.css';
import FootDiagram from './components/FootDiagram';
import StatsMonitor from './components/StatsMonitor';
import io from 'socket.io-client';

function App() {
  const [sensorValues, setSensorValues] = useState({});
  const [socketStatus, setSocketStatus] = useState('Connecting...');
  const [arduinoStatus, setArduinoStatus] = useState({
    connected: false,
    message: 'Arduino not connected',
    port: '',
    last_data_time: null
  });
  const [availablePorts, setAvailablePorts] = useState([]);
  const [selectedPort, setSelectedPort] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [connectionError, setConnectionError] = useState('');
  const [dataRate, setDataRate] = useState(0);
  const [lastUpdateTime, setLastUpdateTime] = useState(null);
  
  const socketRef = useRef(null);
  const updateCountRef = useRef(0);
  const lastRateUpdateRef = useRef(Date.now());

  // Fetch available ports
  const fetchPorts = useCallback(async () => {
    try {
      const response = await fetch('http://localhost:5000/api/ports');
      if (response.ok) {
        const ports = await response.json();
        setAvailablePorts(ports);
        
        // Auto-select first port if none selected
        if (ports.length > 0 && !selectedPort) {
          setSelectedPort(ports[0].device);
        }
        
        setConnectionError('');
        return true;
      } else {
        setConnectionError('Failed to fetch ports');
        return false;
      }
    } catch (error) {
      console.error('Error fetching ports:', error);
      setConnectionError('Cannot connect to server. Is it running?');
      return false;
    }
  }, [selectedPort]);

  // Connect to selected port
  const connectToPort = async () => {
    if (!selectedPort) return;
    
    setIsLoading(true);
    setConnectionError('');
    
    try {
      const response = await fetch('http://localhost:5000/api/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ port: selectedPort })
      });
      
      const result = await response.json();
      
      if (result.success) {
        console.log('Connection initiated:', result.message);
      } else {
        setConnectionError(result.message);
      }
    } catch (error) {
      console.error('Error connecting to port:', error);
      setConnectionError('Failed to connect to port');
    } finally {
      setIsLoading(false);
    }
  };

  // Disconnect from port
  const disconnectPort = async () => {
    setIsLoading(true);
    setConnectionError('');
    
    try {
      const response = await fetch('http://localhost:5000/api/disconnect', {
        method: 'POST'
      });
      
      const result = await response.json();
      console.log(result.message);
      
      // Reset data rate
      setDataRate(0);
      updateCountRef.current = 0;
    } catch (error) {
      console.error('Error disconnecting:', error);
      setConnectionError('Failed to disconnect');
    } finally {
      setIsLoading(false);
    }
  };

  // Refresh ports
  const handleRefreshPorts = () => {
    fetchPorts();
  };

  // Calculate data rate
  const calculateDataRate = useCallback(() => {
    const now = Date.now();
    const elapsed = (now - lastRateUpdateRef.current) / 1000; // seconds
    
    if (elapsed >= 1) {
      const rate = updateCountRef.current / elapsed;
      setDataRate(Math.round(rate * 10) / 10); // Round to 1 decimal
      
      updateCountRef.current = 0;
      lastRateUpdateRef.current = now;
    }
  }, []);

  useEffect(() => {
    // Initialize sensor values
    const initialValues = {};
    for (let i = 1; i <= 30; i++) {
      initialValues[`sensor_${i}`] = 0;
    }
    setSensorValues(initialValues);

    // Fetch available ports
    fetchPorts();

    // Setup WebSocket connection
    const socket = io('http://localhost:5000', {
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionAttempts: 5
    });
    
    socketRef.current = socket;
    
    socket.on('connect', () => {
      console.log('WebSocket connected');
      setSocketStatus('Connected');
      setConnectionError('');
    });
    
    socket.on('disconnect', () => {
      console.log('WebSocket disconnected');
      setSocketStatus('Disconnected');
      setDataRate(0);
    });
    
    socket.on('connect_error', (error) => {
      console.error('WebSocket connection error:', error);
      setSocketStatus('Connection Error');
      setConnectionError('Cannot connect to server');
    });
    
    socket.on('sensor_update', (data) => {
      setSensorValues(data);
      setLastUpdateTime(new Date().toLocaleTimeString());
      updateCountRef.current++;
    });
    
    socket.on('arduino_status', (status) => {
      console.log('Arduino status update:', status);
      setArduinoStatus(status);
      
      if (!status.connected) {
        setDataRate(0);
        updateCountRef.current = 0;
      }
    });
    
    // Fetch initial data
    const fetchInitialData = async () => {
      try {
        const response = await fetch('http://localhost:5000/api/sensors');
        if (response.ok) {
          const data = await response.json();
          setSensorValues(data.sensor_data);
          setArduinoStatus(data.arduino_status);
        }
      } catch (error) {
        console.error('Error fetching initial data:', error);
      }
    };
    
    fetchInitialData();
    
    // Setup data rate calculation interval
    const rateInterval = setInterval(calculateDataRate, 100);
    
    // Cleanup
    return () => {
      socket.disconnect();
      clearInterval(rateInterval);
    };
  }, [fetchPorts, calculateDataRate]);

  // Format last update time
  const getTimeSinceLastUpdate = () => {
    if (!arduinoStatus.last_data_time) return 'Never';
    
    const lastUpdate = new Date(arduinoStatus.last_data_time);
    const now = new Date();
    const diffSeconds = Math.floor((now - lastUpdate) / 1000);
    
    if (diffSeconds < 2) return 'Just now';
    if (diffSeconds < 60) return `${diffSeconds}s ago`;
    if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)}m ago`;
    return lastUpdate.toLocaleTimeString();
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>Smart Socks Pressure Visualization</h1>
        <div className="status-container">
          <span className={`status-indicator ${socketStatus === 'Connected' ? 'connected' : 'disconnected'}`}>
            🌐 Server: {socketStatus}
          </span>
          <span className={`status-indicator ${arduinoStatus.connected ? 'connected' : 'disconnected'}`}>
            🔌 Arduino: {arduinoStatus.connected ? 'Connected' : 'Disconnected'}
          </span>
          {arduinoStatus.connected && (
            <>
              <span className="status-indicator streaming">
                📡 {dataRate} Hz
              </span>
              <span className="status-indicator info">
                🕐 {getTimeSinceLastUpdate()}
              </span>
            </>
          )}
        </div>
      </header>
      
      <div className="control-panel">
        <div className="port-selector">
          <label htmlFor="port-select">Arduino Port:</label>
          <select 
            id="port-select"
            value={selectedPort}
            onChange={(e) => setSelectedPort(e.target.value)}
            disabled={arduinoStatus.connected || isLoading}
            className={availablePorts.length === 0 ? 'empty' : ''}
          >
            <option value="">
              {availablePorts.length === 0 ? 'No ports found' : 'Select a port'}
            </option>
            {availablePorts.map((port, index) => (
              <option key={index} value={port.device}>
                {port.device} - {port.description}
              </option>
            ))}
          </select>
          <button 
            onClick={handleRefreshPorts} 
            disabled={isLoading || arduinoStatus.connected}
            className="button refresh"
            title="Refresh port list"
          >
            🔄 Refresh
          </button>
        </div>
        
        <div className="connection-controls">
          {!arduinoStatus.connected ? (
            <button 
              onClick={connectToPort} 
              disabled={!selectedPort || isLoading || availablePorts.length === 0}
              className="button connect"
            >
              {isLoading ? 'Connecting...' : '▶️ Connect'}
            </button>
          ) : (
            <button 
              onClick={disconnectPort} 
              disabled={isLoading}
              className="button disconnect"
            >
              {isLoading ? 'Disconnecting...' : '⏹️ Disconnect'}
            </button>
          )}
        </div>
      </div>

      {connectionError && (
        <div className="error-banner">
          <p>❌ {connectionError}</p>
        </div>
      )}

      {!arduinoStatus.connected && !connectionError && (
        <div className="arduino-error">
          <p>⚠️ Arduino Not Connected</p>
          <p className="error-message">{arduinoStatus.message}</p>
          {availablePorts.length === 0 ? (
            <p>No Arduino devices detected. Please connect your Arduino and click Refresh.</p>
          ) : (
            <p>Select a port from the dropdown and click Connect.</p>
          )}
        </div>
      )}
      
      <div className="main-content centered">
        <div className="visualization-container">
          <FootDiagram sensorValues={sensorValues} />
        </div>
      </div>
    </div>
  );
}

export default App;