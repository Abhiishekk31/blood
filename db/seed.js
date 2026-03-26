const pool = require('./pool');
const bcrypt = require('bcryptjs');

async function seed() {
  const client = await pool.connect();
  try {
    // Check if data already exists
    const existingUsers = await client.query('SELECT COUNT(*) FROM users');
    if (parseInt(existingUsers.rows[0].count) > 0) {
      console.log('ℹ️  Database already seeded, skipping...');
      return;
    }

    await client.query('BEGIN');

    const adminHash = await bcrypt.hash('admin123', 10);
    const userHash = await bcrypt.hash('user123', 10);

    // Seed admin user
    await client.query(`
      INSERT INTO users (name, email, password_hash, role, blood_group, phone, city)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, ['Admin User', 'admin@blood.app', adminHash, 'admin', 'A+', '9876543210', 'Mumbai']);

    // Seed test user
    await client.query(`
      INSERT INTO users (name, email, password_hash, role, blood_group, phone, city)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, ['Test User', 'user@blood.app', userHash, 'user', 'O+', '9876543211', 'Delhi']);

    // Seed blood inventory for all 8 blood groups
    const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
    for (const bg of bloodGroups) {
      const units = Math.floor(Math.random() * 50) + 5; // 5-54 units
      await client.query(`
        INSERT INTO blood_inventory (blood_group, units_available)
        VALUES ($1, $2)
      `, [bg, units]);
    }

    // Seed sample blood requests
    const sampleRequests = [
      {
        requested_by: 2,
        blood_group: 'O+',
        units_needed: 3,
        hospital_name: 'Apollo Hospital',
        city: 'Delhi',
        urgency: 'high',
        description: 'Urgent requirement for surgery patient. O+ blood needed immediately.'
      },
      {
        requested_by: 2,
        blood_group: 'A-',
        units_needed: 2,
        hospital_name: 'Max Hospital',
        city: 'Mumbai',
        urgency: 'critical',
        description: 'Critical accident case. A- blood needed within 2 hours.'
      },
      {
        requested_by: 1,
        blood_group: 'B+',
        units_needed: 1,
        hospital_name: 'AIIMS',
        city: 'Delhi',
        urgency: 'medium',
        description: 'Scheduled operation next week. Need B+ blood for preparation.'
      },
      {
        requested_by: 2,
        blood_group: 'AB+',
        units_needed: 4,
        hospital_name: 'Fortis Hospital',
        city: 'Bangalore',
        urgency: 'low',
        description: 'Building blood bank reserve. AB+ donations welcome.'
      }
    ];

    for (const req of sampleRequests) {
      await client.query(`
        INSERT INTO blood_requests (requested_by, blood_group, units_needed, hospital_name, city, urgency, description)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
      `, [req.requested_by, req.blood_group, req.units_needed, req.hospital_name, req.city, req.urgency, req.description]);
    }

    await client.query('COMMIT');
    console.log('✅ Database seeded successfully');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Seed failed:', err.message);
    throw err;
  } finally {
    client.release();
  }
}

module.exports = seed;
