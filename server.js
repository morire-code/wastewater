// server.js - Backend API untuk Wastewater Monitoring System
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const http = require('http');
const socketIO = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = socketIO(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Konfigurasi database
const dbConfig = {
    host: 'localhost',
    user: 'root',
    password: 'Fadlica1.',
    database: 'wastewater_monitoring',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
};

// Create connection pool
const pool = mysql.createPool(dbConfig);

// Test database connection dan setup initial data
async function initializeDatabase() {
    try {
        const connection = await pool.getConnection();
        console.log('✅ Database connected successfully');
        
        // Setup database tables jika belum ada
        await setupDatabaseTables();
        
        connection.release();
    } catch (error) {
        console.error('❌ Database connection failed:', error.message);
    }
}

// Function untuk setup database tables 
async function setupDatabaseTables() {
    try {
        console.log('🔄 Setting up database tables...');

        // Buat tabel sensor_data jika belum ada
        await pool.query(`
            CREATE TABLE IF NOT EXISTS sensor_data (
                id INT AUTO_INCREMENT PRIMARY KEY,
                ph_value DECIMAL(4,2),
                tds_value INT,
                do_value DECIMAL(4,2),
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Buat tabel pump_status jika belum ada (SIMPLE VERSION)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS pump_status (
                id INT AUTO_INCREMENT PRIMARY KEY,
                pump_name VARCHAR(50) UNIQUE,
                status BOOLEAN DEFAULT FALSE,
                last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Buat tabel system_config jika belum ada (SIMPLE VERSION - tanpa description)
        await pool.query(`
            CREATE TABLE IF NOT EXISTS system_config (
                id INT AUTO_INCREMENT PRIMARY KEY,
                config_key VARCHAR(50) UNIQUE,
                config_value VARCHAR(100)
            )
        `);

        // Buat tabel activity_log jika belum ada
        await pool.query(`
            CREATE TABLE IF NOT EXISTS activity_log (
                id INT AUTO_INCREMENT PRIMARY KEY,
                activity_type VARCHAR(50),
                description TEXT,
                timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Buat atau replace view latest_sensor_data
        await pool.query(`
            CREATE OR REPLACE VIEW latest_sensor_data AS 
            SELECT * FROM sensor_data ORDER BY timestamp DESC LIMIT 1
        `);

        // Insert initial pump status jika belum ada
        await pool.query(`
            INSERT IGNORE INTO pump_status (pump_name, status) VALUES 
            ('phPump', FALSE),
            ('tdsPump', FALSE),
            ('boxPump', FALSE),
            ('finalPump', FALSE),
            ('aerator', FALSE)
        `);

        // Insert default configuration (SIMPLE VERSION - tanpa description)
        await pool.query(`
            INSERT IGNORE INTO system_config (config_key, config_value) VALUES 
            ('operation_mode', 'auto'),
            ('ph_min', '6.5'),
            ('ph_max', '7.5'),
            ('tds_max', '600'),
            ('do_min', '6.0')
        `);

        // Insert sample data untuk testing jika tabel kosong
        const [sensorCount] = await pool.query('SELECT COUNT(*) as count FROM sensor_data');
        if (sensorCount[0].count === 0) {
            await pool.query(`
                INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES 
                (7.2, 350, 6.8),
                (7.1, 380, 6.5),
                (7.3, 320, 7.0),
                (6.9, 420, 6.2),
                (7.4, 290, 7.2)
            `);
            console.log('✅ Sample sensor data inserted');
        }

        // Insert sample activity logs jika kosong
        const [logCount] = await pool.query('SELECT COUNT(*) as count FROM activity_log');
        if (logCount[0].count === 0) {
            await pool.query(`
                INSERT INTO activity_log (activity_type, description) VALUES 
                ('system_start', 'Sistem wastewater monitoring dimulai'),
                ('sensor_update', 'Data sensor awal dimuat: pH=7.2, TDS=350, DO=6.8')
            `);
            console.log('✅ Sample activity logs inserted');
        }

        console.log('✅ Database tables initialized successfully');

    } catch (error) {
        console.error('❌ Error initializing database tables:', error.message);
        // Jangan throw error, biarkan server tetap running
    }
}
initializeDatabase();

// ==================== API ENDPOINTS ====================

// Di setiap endpoint, pastikan mengembalikan numbers
// Get latest sensor data
app.get('/api/sensors/latest', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM latest_sensor_data');
        if (rows.length > 0) {
            // Convert to numbers
            const data = {
                ...rows[0],
                ph_value: parseFloat(rows[0].ph_value) || 0,
                tds_value: parseInt(rows[0].tds_value) || 0,
                do_value: parseFloat(rows[0].do_value) || 0
            };
            res.json({
                success: true,
                data: data
            });
        } else {
            res.json({
                success: true,
                data: {
                    ph_value: 7.0,
                    tds_value: 0,
                    do_value: 0,
                    timestamp: new Date()
                }
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get sensor history with pagination - FIXED VERSION
app.get('/api/sensors/history', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 100;
        const offset = parseInt(req.query.offset) || 0;
        
        console.log(`📊 Fetching history: limit=${limit}, offset=${offset}`);
        
        const [rows] = await pool.query(
            'SELECT * FROM sensor_data ORDER BY timestamp DESC LIMIT ? OFFSET ?',
            [limit, offset]
        );
        
        // Get total count
        const [countRows] = await pool.query('SELECT COUNT(*) as total FROM sensor_data');
        const total = countRows[0].total;
        
        console.log(`✅ History data found: ${rows.length} records`);
        
        res.json({
            success: true,
            data: rows,
            pagination: {
                total: total,
                limit: limit,
                offset: offset,
                hasMore: offset + limit < total
            }
        });
    } catch (error) {
        console.error('❌ Error in /api/sensors/history:', error.message);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get sensor statistics - FIXED VERSION
app.get('/api/sensors/stats', async (req, res) => {
    try {
        const period = req.query.period || 'day';
        console.log(`📈 Fetching stats for period: ${period}`);
        
        let dateCondition = '1=1'; // Default to all data
        
        switch(period) {
            case 'day':
                dateCondition = 'DATE(timestamp) = CURDATE()';
                break;
            case 'week':
                dateCondition = 'timestamp >= DATE_SUB(NOW(), INTERVAL 7 DAY)';
                break;
            case 'month':
                dateCondition = 'timestamp >= DATE_SUB(NOW(), INTERVAL 30 DAY)';
                break;
        }
        
        const [stats] = await pool.query(`
            SELECT 
                COUNT(*) as total_readings,
                COALESCE(AVG(ph_value), 0) as avg_ph,
                COALESCE(MIN(ph_value), 0) as min_ph,
                COALESCE(MAX(ph_value), 0) as max_ph,
                COALESCE(AVG(tds_value), 0) as avg_tds,
                COALESCE(MIN(tds_value), 0) as min_tds,
                COALESCE(MAX(tds_value), 0) as max_tds,
                COALESCE(AVG(do_value), 0) as avg_do,
                COALESCE(MIN(do_value), 0) as min_do,
                COALESCE(MAX(do_value), 0) as max_do
            FROM sensor_data
            WHERE ${dateCondition}
        `);
        
        const result = stats[0];
        console.log(`✅ Stats result:`, result);
        
        res.json({
            success: true,
            data: result,
            period: period
        });
    } catch (error) {
        console.error('❌ Error in /api/sensors/stats:', error.message);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get hourly average for charts - FIXED VERSION
app.get('/api/sensors/hourly', async (req, res) => {
    try {
        const hours = parseInt(req.query.hours) || 24;
        console.log(`📉 Fetching hourly data for: ${hours} hours`);
        
        const [rows] = await pool.query(`
            SELECT 
                DATE_FORMAT(timestamp, '%Y-%m-%d %H:00:00') as hour,
                COALESCE(AVG(ph_value), 0) as avg_ph,
                COALESCE(AVG(tds_value), 0) as avg_tds,
                COALESCE(AVG(do_value), 0) as avg_do,
                COUNT(*) as readings
            FROM sensor_data
            WHERE timestamp >= DATE_SUB(NOW(), INTERVAL ? HOUR)
            GROUP BY hour
            ORDER BY hour ASC
        `, [hours]);
        
        console.log(`✅ Hourly data found: ${rows.length} time periods`);
        
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        console.error('❌ Error in /api/sensors/hourly:', error.message);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Add new sensor data (with auto-save to database)
app.post('/api/sensors', async (req, res) => {
    try {
        const { ph, tds, doValue } = req.body;
        
        // Validate input
        if (ph === undefined || tds === undefined || doValue === undefined) {
            return res.status(400).json({
                success: false,
                error: 'Missing required fields: ph, tds, doValue'
            });
        }
        
        // Save to database
        const [result] = await pool.query(
            'INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES (?, ?, ?)',
            [ph, tds, doValue]
        );
        
        const newData = {
            id: result.insertId,
            ph_value: ph,
            tds_value: tds,
            do_value: doValue,
            timestamp: new Date()
        };
        
        // Broadcast ke semua client
        io.emit('sensor_update', newData);
        
        // Log activity
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['sensor_update', `New sensor data: pH=${ph}, TDS=${tds}, DO=${doValue}`]
        );
        
        // Check and control pumps automatically
        await checkAndControlPumps(newData);
        
        res.json({
            success: true,
            data: newData,
            message: 'Sensor data saved successfully'
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get all pump status
app.get('/api/pumps', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM pump_status');
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update pump status (with logging)
app.put('/api/pumps/:pumpName', async (req, res) => {
    try {
        const { pumpName } = req.params;
        const { status } = req.body;
        
        console.log(`🔄 Updating pump ${pumpName} to status: ${status}`);
        
        await pool.query(
            'UPDATE pump_status SET status = ? WHERE pump_name = ?',
            [status, pumpName]
        );
        
        const [rows] = await pool.query(
            'SELECT * FROM pump_status WHERE pump_name = ?',
            [pumpName]
        );
        
        const updatedPump = rows[0];
        console.log('✅ Pump updated in database:', updatedPump);
        
        // ===== PASTIKAN BARIS INI ADA =====
        io.emit('pump_update', updatedPump);
        console.log('📢 WebSocket event emitted to all clients');
        // ==================================
        
        // Log activity
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['pump_update', `${pumpName} status changed to ${status ? 'ON' : 'OFF'}`]
        );
        
        res.json({
            success: true,
            data: updatedPump
        });
    } catch (error) {
        console.error('❌ Error updating pump:', error);
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get pump history/statistics
app.get('/api/pumps/history/:pumpName', async (req, res) => {
    try {
        const { pumpName } = req.params;
        const hours = parseInt(req.query.hours) || 24;
        
        const [rows] = await pool.query(`
            SELECT 
                activity_type,
                description,
                timestamp
            FROM activity_log
            WHERE activity_type = 'pump_update'
            AND description LIKE ?
            AND timestamp >= DATE_SUB(NOW(), INTERVAL ? HOUR)
            ORDER BY timestamp DESC
        `, [`%${pumpName}%`, hours]);
        
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get system configuration
app.get('/api/config', async (req, res) => {
    try {
        const [rows] = await pool.query('SELECT * FROM system_config');
        const config = {};
        rows.forEach(row => {
            config[row.config_key] = row.config_value;
        });
        res.json({
            success: true,
            data: config
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update system configuration
app.put('/api/config/:key', async (req, res) => {
    try {
        const { key } = req.params;
        const { value } = req.body;
        
        await pool.query(
            'UPDATE system_config SET config_value = ? WHERE config_key = ?',
            [value, key]
        );
        
        // Log activity
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['config_update', `Configuration ${key} changed to ${value}`]
        );
        
        // Broadcast ke semua client
        io.emit('config_update', { key, value });
        
        res.json({
            success: true,
            data: { key, value }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ==================== CONTROL MODE ENDPOINTS ====================

// Get current control mode
app.get('/api/control-mode', async (req, res) => {
    try {
        const [rows] = await pool.query(
            'SELECT config_value FROM system_config WHERE config_key = ?',
            ['operation_mode']
        );
        
        if (rows.length > 0) {
            res.json({
                success: true,
                data: {
                    mode: rows[0].config_value
                }
            });
        } else {
            res.status(404).json({
                success: false,
                error: 'Control mode not found'
            });
        }
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Update control mode
app.put('/api/control-mode', async (req, res) => {
    try {
        const { mode } = req.body;
        
        // Validate mode
        const validModes = ['auto', 'manual'];
        if (!validModes.includes(mode)) {
            return res.status(400).json({
                success: false,
                error: 'Invalid mode. Must be "auto" or "manual"'
            });
        }
        
        await pool.query(
            'UPDATE system_config SET config_value = ? WHERE config_key = ?',
            [mode, 'operation_mode']
        );
        
        // Broadcast ke semua client
        io.emit('control_mode_update', { mode });
        
        // Log activity
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['control_mode_update', `Control mode changed to ${mode}`]
        );
        
        res.json({
            success: true,
            data: { mode }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Get activity log with filtering
app.get('/api/logs', async (req, res) => {
    try {
        const limit = parseInt(req.query.limit) || 50;
        const type = req.query.type; // sensor_update, pump_update, config_update
        
        let query = 'SELECT * FROM activity_log';
        let params = [];
        
        if (type) {
            query += ' WHERE activity_type = ?';
            params.push(type);
        }
        
        query += ' ORDER BY timestamp DESC LIMIT ?';
        params.push(limit);
        
        const [rows] = await pool.query(query, params);
        res.json({
            success: true,
            data: rows
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Export data to CSV
app.get('/api/export/csv', async (req, res) => {
    try {
        const startDate = req.query.startDate;
        const endDate = req.query.endDate;
        
        let query = 'SELECT * FROM sensor_data';
        let params = [];
        
        if (startDate && endDate) {
            query += ' WHERE timestamp BETWEEN ? AND ?';
            params.push(startDate, endDate);
        }
        
        query += ' ORDER BY timestamp DESC';
        
        const [rows] = await pool.query(query, params);
        
        // Convert to CSV
        let csv = 'ID,pH Value,TDS Value,DO Value,Timestamp\n';
        rows.forEach(row => {
            csv += `${row.id},${row.ph_value},${row.tds_value},${row.do_value},${row.timestamp}\n`;
        });
        
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', 'attachment; filename=sensor_data.csv');
        res.send(csv);
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// Delete old data (cleanup)
app.delete('/api/sensors/cleanup', async (req, res) => {
    try {
        const days = parseInt(req.query.days) || 30;
        
        const [result] = await pool.query(
            'DELETE FROM sensor_data WHERE timestamp < DATE_SUB(NOW(), INTERVAL ? DAY)',
            [days]
        );
        
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['data_cleanup', `Deleted ${result.affectedRows} records older than ${days} days`]
        );
        
        res.json({
            success: true,
            message: `Deleted ${result.affectedRows} records`,
            deletedRows: result.affectedRows
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            error: error.message
        });
    }
});

// ==================== AUTOMATIC CONTROL LOGIC ====================
async function checkAndControlPumps(sensorData) {
    try {
        const [configRows] = await pool.query('SELECT * FROM system_config');
        const config = {};
        configRows.forEach(row => {
            config[row.config_key] = parseFloat(row.config_value);
        });
        
        // Check if in auto mode
        if (config.operation_mode !== 'auto') return;
        
        const { ph_value, tds_value, do_value } = sensorData;
        
        // Control pH Pump
        const phPumpStatus = ph_value < config.ph_min || ph_value > config.ph_max;
        await updatePumpIfChanged('phPump', phPumpStatus);
        
        // Control TDS Pump
        const tdsPumpStatus = tds_value > config.tds_max;
        await updatePumpIfChanged('tdsPump', tdsPumpStatus);
        
        // Control Box Pump
        const boxPumpStatus = ph_value >= config.ph_min && 
                              ph_value <= config.ph_max && 
                              tds_value <= config.tds_max;
        await updatePumpIfChanged('boxPump', boxPumpStatus);
        
        // Control Final Pump
        const finalPumpStatus = do_value >= config.do_min;
        await updatePumpIfChanged('finalPump', finalPumpStatus);
        
        // Control Aerator
        const aeratorStatus = do_value < config.do_min;
        await updatePumpIfChanged('aerator', aeratorStatus);
        
    } catch (error) {
        console.error('Error in automatic control:', error);
    }
}

async function updatePumpIfChanged(pumpName, newStatus) {
    const [rows] = await pool.query(
        'SELECT status FROM pump_status WHERE pump_name = ?',
        [pumpName]
    );
    
    if (rows.length > 0 && rows[0].status !== newStatus) {
        await pool.query(
            'UPDATE pump_status SET status = ? WHERE pump_name = ?',
            [newStatus, pumpName]
        );
        
        const [updatedRows] = await pool.query(
            'SELECT * FROM pump_status WHERE pump_name = ?',
            [pumpName]
        );
        
        // Log the change
        await pool.query(
            'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
            ['pump_auto_update', `${pumpName} automatically changed to ${newStatus ? 'ON' : 'OFF'}`]
        );
        
        io.emit('pump_update', updatedRows[0]);
    }
}

// ==================== WEBSOCKET ====================
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);
    
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
    });
    
    // Handle sensor data from IoT device (auto-save to database)
    socket.on('sensor_data', async (data) => {
        try {
            const [result] = await pool.query(
                'INSERT INTO sensor_data (ph_value, tds_value, do_value) VALUES (?, ?, ?)',
                [data.ph, data.tds, data.do]
            );
            
            const newData = {
                id: result.insertId,
                ph_value: data.ph,
                tds_value: data.tds,
                do_value: data.do,
                timestamp: new Date()
            };
            
            // Broadcast to all clients
            io.emit('sensor_update', newData);
            
            // Log activity
            await pool.query(
                'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
                ['sensor_update', `Sensor data received via WebSocket: pH=${data.ph}, TDS=${data.tds}, DO=${data.do}`]
            );
            
            // Check and control pumps automatically
            await checkAndControlPumps(newData);
            
        } catch (error) {
            console.error('Error saving sensor data:', error);
            socket.emit('error', { message: 'Failed to save sensor data' });
        }
    });
});

// ==================== SCHEDULED TASKS ====================
// Auto cleanup old data setiap hari
setInterval(async () => {
    try {
        const [result] = await pool.query(
            'DELETE FROM sensor_data WHERE timestamp < DATE_SUB(NOW(), INTERVAL 90 DAY)'
        );
        
        if (result.affectedRows > 0) {
            console.log(`Auto cleanup: Deleted ${result.affectedRows} old records`);
            await pool.query(
                'INSERT INTO activity_log (activity_type, description) VALUES (?, ?)',
                ['auto_cleanup', `Auto deleted ${result.affectedRows} records older than 90 days`]
            );
        }
    } catch (error) {
        console.error('Auto cleanup error:', error);
    }
}, 24 * 60 * 60 * 1000); // Run every 24 hours

// ==================== SERVER START ====================
const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
    console.log(`
    ╔═══════════════════════════════════════════════╗
    ║  Wastewater Monitoring System - Backend      ║
    ║  Server running on port ${PORT}                 ║
    ║  http://localhost:${PORT}                       ║
    ║                                               ║
    ║  Features:                                    ║
    ║  ✓ Auto-save all sensor data to database    ║
    ║  ✓ Real-time monitoring via WebSocket       ║
    ║  ✓ Automatic pump control                   ║
    ║  ✓ Activity logging                         ║
    ║  ✓ Data export & statistics                 ║
    ║  ✓ Auto database setup                      ║
    ║  ✓ Control mode management                  ║
    ╚═══════════════════════════════════════════════╝
    `);
});

// Graceful shutdown
process.on('SIGTERM', async () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(async () => {
        await pool.end();
        console.log('HTTP server closed');
    });
});