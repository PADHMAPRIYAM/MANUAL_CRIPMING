// server.js

const express = require("express");
const sql = require("mssql");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");
const path = require("path");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static("public"));
app.use(cors());

// ---------------------- DATABASE CONNECTION (MS SQL) ---------------------- //

const dbConfig = {
  user: "PRIYAM",                     // Change this if using another user
  password: "erp2025",       // Replace with your actual SQL password
  server: "priyaM\\SQLEXPRESS",    // Example: 'PRIYA\\SQLEXPRESS'  <-- double backslash!
  port: 1433,
  database: "manual_crimping",
  options: {
    encrypt: false,               // Set true for Azure
    trustServerCertificate: false, // Allow self-signed certs
  },
};

// Connect once globally
sql.connect(dbConfig)
  .then(() => console.log("✅ Connected to MS SQL Server."))
  .catch((err) => console.error("❌ Database connection failed:", err));

async function executeQuery(query, params = []) {
  try {
    const pool = await sql.connect(dbConfig);
    const request = pool.request();

    // Replace '?' with @param0, @param1, ...
    let paramIndex = 0;
    const formattedQuery = query.replace(/\?/g, () => `@param${paramIndex++}`);

    // Bind parameters dynamically
    params.forEach((param, i) => {
      request.input(`param${i}`, param);
    });

    const result = await request.query(formattedQuery);
    return result.recordset;
  } catch (err) {
    console.error("❌ SQL error:", err);
    throw err;
  }
}


// ---------------------- CREATE TABLES IF NOT EXIST ---------------------- //
async function createTables() {
  try {
    await executeQuery(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='applicator_master' AND xtype='U')
      CREATE TABLE applicator_master (
        unit VARCHAR,
        appName VARCHAR(100),
        appNo VARCHAR(50),
        size1 DECIMAL(6,3),
        size2 DECIMAL(6,3),
        type1 VARCHAR(50),
        type2 VARCHAR(50),
        ch DECIMAL(6,3),
        vh DECIMAL(6,3),
        spc VARCHAR(50)
      );
    `);

    await executeQuery(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='observation_master' AND xtype='U')
      CREATE TABLE observation_master (
        appName VARCHAR(100),
        appNo VARCHAR(50),
        size1 DECIMAL(6,3),
        size2 DECIMAL(6,3),
        type1 VARCHAR(50),
        type2 VARCHAR(50),
        chMic DECIMAL(6,3),
        vhMic DECIMAL(6,3)
      );
    `);

    await executeQuery(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='users' AND xtype='U')    
CREATE TABLE users (
    role VARCHAR(50) NOT NULL,
    id VARCHAR(50) NOT NULL,
    name VARCHAR(50) NOT NULL,
    password VARCHAR(50) NOT NULL,
    privilege VARCHAR(50) NOT NULL
);
    `);
    console.log("✅ Tables checked/created successfully.");
  } catch (err) {
    console.error("❌ Error creating tables:", err);
  }
}

createTables();



// ✅ LOGIN endpoint
app.post("/login", async (req, res) => {
  const { name, password } = req.body;
  try {
    const pool = await sql.connect(dbConfig);
    const result = await pool
      .request()
      .input("username", sql.VarChar, name)
      .input("password", sql.VarChar, password)
      .query("SELECT * FROM users WHERE name=@username AND password=@password");

    if (result.recordset.length > 0) {
      const user = result.recordset[0];
      res.json({
        success: true,
        message: "Login successful",
        username: user.name,
        role: user.role,
        privilege: user.privilege,
      });
    } else {
      res.json({ success: false, message: "Invalid username or password" });
    }
  } catch (err) {
    console.error("Login Error:", err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// ---------------------- ROUTES ---------------------- //

// Add user
app.post("/addUser", async (req, res) => {
  try {
    const { role, id, name, password, privilege } = req.body;
    // Convert privileges array to string if needed
    const privilegeString = Array.isArray(privilege) ? privilege.join(",") : privilege;
    const sql = `
      INSERT INTO users (role, id, name, password, privilege)
      VALUES (?, ?, ?, ?, ?)
    `;
    await executeQuery(sql, [role, id, name, password, privilegeString]);
    res.send("✅ User added successfully!");
  } catch (error) {
    console.error("❌ Error inserting user:", error);
    res.status(500).send("Error adding user");
  }
});


// Delete user
app.delete("/deleteUser/:id", async (req, res) => {
  const id = req.params.id;
  try {
    await executeQuery("DELETE FROM users WHERE id = ?", [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err });
  }
});


app.get("/user", async (req, res) => {
  try {
    const results = await executeQuery("SELECT * FROM users WHERE user IS NOT NULL");
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});


// Add App
app.post("/add", async (req, res) => {
  const { unit, appNo, appName, size1, size2, type1, type2, ch, vh, spc } = req.body;

  try {
    await executeQuery(
      `INSERT INTO applicator_master (unit, appName, appNo, size1, size2, type1, type2, ch, vh, spc)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [unit, appName, appNo, size1, size2, type1, type2, ch, vh, spc]
    );
    res.json("Applicator added successfully!");
  } catch {
    res.status(500).json("Database error");
  }
});

// Delete App
app.delete("/deleteApp/:appName/:appNo", async (req, res) => {
  const { appName, appNo } = req.params;
  try {
    await executeQuery("DELETE FROM applicator_master WHERE appName = ? and appNo = ?", [appName, appNo]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err });
  }
});

// Get all Apps
app.get("/apps", async (req, res) => {
  try {
    const results = await executeQuery("SELECT * FROM applicator_master");
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err });
  }
});

// Search by App Name
app.get("/searchByName", async (req, res) => {
  const appName = req.query.appName;
  try {
    let results;
    if (!appName) {
      results = await executeQuery("SELECT * FROM applicator_master");
    } else {
      results = await executeQuery(
        "SELECT * FROM applicator_master WHERE appName LIKE ?",
        [`%${appName}%`]
      );
    }
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: err });
  }
});

// Get full details of a specific App Name
app.get("/getAppDetailsByName", async (req, res) => {
  const appName = req.query.appName;
  if (!appName) return res.status(400).json({ error: "App Name required" });

  try {
    const results = await executeQuery(
      "SELECT * FROM applicator_master WHERE appName = ?",
      [appName]
    );
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// Get options for dropdowns
app.get("/get-options", async (req, res) => {
  const type = req.query.type;

  const columnMap = {
    appName: "appName",
    appNo: "appNo",
    size1: "size1",
    size2: "size2",
    type1: "type1",
    type2: "type2",
    ch: "ch",
    vh: "vh",
  };

  const column = columnMap[type];
  if (!column) return res.status(400).json({ error: "Invalid type" });

  try {
    const results = await executeQuery(
      `SELECT DISTINCT ${column} FROM applicator_master WHERE ${column} IS NOT NULL`
    );
    res.json(results.map((r) => r[column]));
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// Add Observation
app.post("/addObservation", async (req, res) => {
  const { appName, appNo, size1, size2, type1, type2, chMic, vhMic } = req.body;

  if (!appName || !appNo)
    return res.status(400).send("Applicator Name and Number required");

  try {
    await executeQuery(
      `INSERT INTO observation_master (appName, appNo, size1, size2, type1, type2, chMic, vhMic)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [appName, appNo, size1, size2, type1, type2, chMic, vhMic]
    );
    res.send("Observation saved successfully!");
  } catch {
    res.status(500).send("Error saving observation");
  }
});

// Get Observations
app.get("/observations", async (req, res) => {
  try {
    const results = await executeQuery("SELECT * FROM observation_master WHERE appName IS NOT NULL");
    res.json(results);
  } catch (err) {
    res.status(500).json({ error: "Database error" });
  }
});

// ---------------------- SERVER START ---------------------- //
const port = 7000;
server.listen(port, () => {
  console.log(`🚀 Server running at http://localhost:${port}`);
});


