const express = require('express');
const pool = require('../db/pool');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// GET /api/inventory — get all blood group stock
router.get('/', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM blood_inventory ORDER BY blood_group'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Get inventory error:', err);
    res.status(500).json({ error: 'Failed to fetch inventory.' });
  }
});

// PUT /api/inventory/:blood_group — update units (admin only)
router.put('/:blood_group', authenticate, requireAdmin, async (req, res) => {
  try {
    const bloodGroup = decodeURIComponent(req.params.blood_group);
    const { units_available } = req.body;

    if (units_available === undefined || units_available < 0) {
      return res.status(400).json({ error: 'Valid units_available value required (>= 0).' });
    }

    const result = await pool.query(
      `UPDATE blood_inventory
       SET units_available = $1, last_updated = CURRENT_TIMESTAMP
       WHERE blood_group = $2
       RETURNING *`,
      [units_available, bloodGroup]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Blood group not found in inventory.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Update inventory error:', err);
    res.status(500).json({ error: 'Failed to update inventory.' });
  }
});

module.exports = router;
