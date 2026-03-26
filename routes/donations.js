const express = require('express');
const pool = require('../db/pool');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// GET /api/donations — admin: all, user: own
router.get('/', authenticate, async (req, res) => {
  try {
    let query, params;

    if (req.user.role === 'admin') {
      query = `
        SELECT d.*, u.name as donor_name
        FROM donations d
        JOIN users u ON d.donor_id = u.id
        ORDER BY d.donation_date DESC, d.created_at DESC
      `;
      params = [];
    } else {
      query = `
        SELECT d.*, u.name as donor_name
        FROM donations d
        JOIN users u ON d.donor_id = u.id
        WHERE d.donor_id = $1
        ORDER BY d.donation_date DESC, d.created_at DESC
      `;
      params = [req.user.id];
    }

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('List donations error:', err);
    res.status(500).json({ error: 'Failed to fetch donations.' });
  }
});

// POST /api/donations — log a donation
router.post('/', authenticate, async (req, res) => {
  try {
    const { blood_group, units, donation_date, hospital_name, city, notes, request_id } = req.body;

    if (!blood_group || !units) {
      return res.status(400).json({ error: 'Blood group and units are required.' });
    }

    const result = await pool.query(
      `INSERT INTO donations (donor_id, request_id, blood_group, units, donation_date, hospital_name, city, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        req.user.id,
        request_id || null,
        blood_group,
        units,
        donation_date || new Date().toISOString().split('T')[0],
        hospital_name || null,
        city || null,
        notes || null
      ]
    );

    // Update user's last_donated_at
    await pool.query(
      'UPDATE users SET last_donated_at = $1 WHERE id = $2',
      [donation_date || new Date().toISOString().split('T')[0], req.user.id]
    );

    // Update blood_inventory
    await pool.query(
      'UPDATE blood_inventory SET units_available = units_available + $1, last_updated = CURRENT_TIMESTAMP WHERE blood_group = $2',
      [units, blood_group]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Create donation error:', err);
    res.status(500).json({ error: 'Failed to log donation.' });
  }
});

// DELETE /api/donations/:id
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const donationId = parseInt(req.params.id);

    const existing = await pool.query('SELECT * FROM donations WHERE id = $1', [donationId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Donation not found.' });
    }

    // Only owner or admin can delete
    if (req.user.role !== 'admin' && existing.rows[0].donor_id !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own donations.' });
    }

    await pool.query('DELETE FROM donations WHERE id = $1', [donationId]);
    res.json({ message: 'Donation deleted successfully.' });
  } catch (err) {
    console.error('Delete donation error:', err);
    res.status(500).json({ error: 'Failed to delete donation.' });
  }
});

module.exports = router;
