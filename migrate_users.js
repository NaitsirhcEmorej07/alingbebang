const { connect } = require('@tidbcloud/serverless');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

async function migrate() {
  const db = connect({
    host: process.env.DB_HOST,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'aling_bebang_store'
  });

  console.log('Creating users table in TiDB Cloud...');
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(100) NOT NULL UNIQUE,
      email VARCHAR(150) NULL,
      password_hash VARCHAR(255) NOT NULL,
      full_name VARCHAR(150) NOT NULL,
      phone VARCHAR(50) NULL,
      office_room VARCHAR(100) NULL,
      role VARCHAR(20) NOT NULL DEFAULT 'customer',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_role (role)
    )
  `);

  console.log('Checking orders table for user columns...');
  try {
    await db.execute(`ALTER TABLE orders ADD COLUMN user_id INT NULL`);
  } catch (err) {
    // Column might already exist
  }
  try {
    await db.execute(`ALTER TABLE orders ADD COLUMN customer_name VARCHAR(150) NULL`);
  } catch (err) {
    // Column might already exist
  }

  console.log('Migration complete! Users table ready.');
}

migrate().catch(err => {
  console.error('Migration error:', err);
  process.exit(1);
});
