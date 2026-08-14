const { Pool } = require("pg");

// =====================================
// POSTGRESQL CONNECTION
// =====================================

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,

  ssl: {
    rejectUnauthorized: false,
  },
});

// =====================================
// DATABASE ERROR
// =====================================

pool.on("error", (error) => {
  console.error("PostgreSQL error:", error.message);
});

// =====================================
// INITIALIZE DATABASE
// =====================================

async function initializeDatabase() {
  // =================================
  // CREATE TABLES
  // =================================

  await pool.query(`
        CREATE TABLE IF NOT EXISTS teams (
            id SERIAL PRIMARY KEY,
            name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS rooms (
            id SERIAL PRIMARY KEY,
            name TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS bookings (
            id SERIAL PRIMARY KEY,

            team_id INTEGER NOT NULL,
            room_id INTEGER NOT NULL,

            date TEXT NOT NULL,

            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,

            user_id TEXT NOT NULL,

            created_at TIMESTAMPTZ
                DEFAULT CURRENT_TIMESTAMP,

            FOREIGN KEY (team_id)
                REFERENCES teams(id),

            FOREIGN KEY (room_id)
                REFERENCES rooms(id),

            UNIQUE (
                room_id,
                date,
                start_time
            )
        );
    `);

  // =================================
  // INSERT 16 TEAMS
  // =================================

  const teamResult = await pool.query("SELECT COUNT(*) FROM teams");

  const teamCount = Number(teamResult.rows[0].count);

  if (teamCount === 0) {
    for (let i = 1; i <= 16; i++) {
      await pool.query(
        `
                INSERT INTO teams (name)
                VALUES ($1)
                `,
        [`Team ${i}`],
      );
    }
  }

  // =================================
  // INSERT 3 ROOMS
  // =================================

  const roomResult = await pool.query("SELECT COUNT(*) FROM rooms");

  const roomCount = Number(roomResult.rows[0].count);

  if (roomCount === 0) {
    for (let i = 1; i <= 3; i++) {
      await pool.query(
        `
                INSERT INTO rooms (name)
                VALUES ($1)
                `,
        [`Room ${i}`],
      );
    }
  }
}

// =====================================
// INITIALIZE
// =====================================

async function startDatabase() {
  try {
    await initializeDatabase();

    console.log("PostgreSQL database ready.");
  } catch (error) {
    console.error("Database initialization failed:", error.message);

    throw error;
  }
}

module.exports = {
  pool,
  startDatabase,
};
