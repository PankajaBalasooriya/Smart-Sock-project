// src/components/StatsMonitor.js
import React, { useState, useEffect } from 'react';
import './StatsMonitor.css';

function StatsMonitor({ sensorValues, dataRate, isConnected }) {
  const [stats, setStats] = useState({
    min: 0,
    max: 0,
    average: 0,
    activeSensors: 0
  });

  useEffect(() => {
    if (!isConnected || !sensorValues) {
      setStats({ min: 0, max: 0, average: 0, activeSensors: 0 });
      return;
    }

    // Calculate statistics from sensor values
    const values = Object.values(sensorValues).filter(v => typeof v === 'number');
    
    if (values.length === 0) {
      return;
    }

    const min = Math.min(...values);
    const max = Math.max(...values);
    const sum = values.reduce((acc, val) => acc + val, 0);
    const average = sum / values.length;
    const activeSensors = values.filter(v => v > 10).length; // Threshold of 10

    setStats({
      min: Math.round(min),
      max: Math.round(max),
      average: Math.round(average * 10) / 10,
      activeSensors
    });
  }, [sensorValues, isConnected]);

  return (
    <div className="stats-monitor">
      <h3>📊 Live Statistics</h3>
      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Data Rate</div>
          <div className="stat-value">{dataRate.toFixed(1)} Hz</div>
        </div>
        
        <div className="stat-card">
          <div className="stat-label">Min Pressure</div>
          <div className="stat-value">{stats.min}</div>
        </div>
        
        <div className="stat-card">
          <div className="stat-label">Max Pressure</div>
          <div className="stat-value">{stats.max}</div>
        </div>
        
        <div className="stat-card">
          <div className="stat-label">Average</div>
          <div className="stat-value">{stats.average}</div>
        </div>
        
        <div className="stat-card">
          <div className="stat-label">Active Sensors</div>
          <div className="stat-value">{stats.activeSensors}/30</div>
          <div className="stat-bar">
            <div 
              className="stat-bar-fill" 
              style={{ width: `${(stats.activeSensors / 30) * 100}%` }}
            ></div>
          </div>
        </div>
        
        <div className="stat-card">
          <div className="stat-label">Status</div>
          <div className={`stat-value ${isConnected ? 'status-ok' : 'status-error'}`}>
            {isConnected ? '✓ Live' : '✗ Offline'}
          </div>
        </div>
      </div>
    </div>
  );
}

export default StatsMonitor;