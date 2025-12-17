-- Database Schema untuk Wastewater Monitoring System

CREATE DATABASE IF NOT EXISTS wastewater_monitoring;
USE wastewater_monitoring;

-- Tabel untuk data sensor
CREATE TABLE sensor_data (
    id INT AUTO_INCREMENT PRIMARY KEY,
    ph_value DECIMAL(4,2),
    tds_value INT,
    do_value DECIMAL(4,2),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_timestamp (timestamp)
);

-- Tabel untuk status pompa
CREATE TABLE pump_status (
    id INT AUTO_INCREMENT PRIMARY KEY,
    pump_name VARCHAR(50) NOT NULL,
    status BOOLEAN NOT NULL,
    mode VARCHAR(20) DEFAULT 'auto',
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY unique_pump (pump_name)
);

-- Tabel untuk log aktivitas
CREATE TABLE activity_log (
    id INT AUTO_INCREMENT PRIMARY KEY,
    activity_type VARCHAR(50),
    description TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_timestamp (timestamp)
);

-- Tabel untuk konfigurasi sistem
CREATE TABLE system_config (
    id INT AUTO_INCREMENT PRIMARY KEY,
    config_key VARCHAR(100) NOT NULL UNIQUE,
    config_value TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Insert data awal untuk pompa
INSERT INTO pump_status (pump_name, status, mode) VALUES
('phPump', FALSE, 'auto'),
('tdsPump', FALSE, 'auto'),
('boxPump', FALSE, 'auto'),
('finalPump', FALSE, 'auto'),
('aerator', FALSE, 'auto');

-- Insert konfigurasi default
INSERT INTO system_config (config_key, config_value) VALUES
('operation_mode', 'auto'),
('ph_min', '6.5'),
('ph_max', '9.0'),
('tds_max', '800'),
('do_min', '2.0');

-- View untuk data sensor terbaru
CREATE VIEW latest_sensor_data AS
SELECT * FROM sensor_data
ORDER BY timestamp DESC
LIMIT 1;

-- Cek dan pastikan operation_mode sudah ada dengan nilai default 'auto'
INSERT INTO system_config (config_key, config_value) 
VALUES ('operation_mode', 'auto')
ON DUPLICATE KEY UPDATE config_value = 'auto';