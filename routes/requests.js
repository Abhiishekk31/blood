const express = require('express');
const pool = require('../db/pool');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// GET /api/requests — list all open requests (with optional blood_group filter)
router.get('/', authenticate, async (req, res) => {
  try {
    const { blood_group, status } = req.query;
    let query = `
      SELECT br.*, u.name as requester_name, u.email as requester_email, u.phone as requester_phone
      FROM blood_requests br
      JOIN users u ON br.requested_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (blood_group) {
      params.push(blood_group);
      query += ` AND br.blood_group = $${params.length}`;
    }

    if (status) {
      params.push(status);
      query += ` AND br.status = $${params.length}`;
    } else {
      query += ` AND br.status = 'open'`;
    }

    query += ' ORDER BY CASE br.urgency WHEN \'critical\' THEN 1 WHEN \'high\' THEN 2 WHEN \'medium\' THEN 3 WHEN \'low\' THEN 4 END, br.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('List requests error:', err);
    res.status(500).json({ error: 'Failed to fetch blood requests.' });
  }
});

// GET /api/requests/admin/all — admin only, list all requests regardless of status
router.get('/admin/all', authenticate, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT br.*, u.name as requester_name, u.email as requester_email, u.phone as requester_phone
      FROM blood_requests br
      JOIN users u ON br.requested_by = u.id
      ORDER BY br.created_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    console.error('List all requests error:', err);
    res.status(500).json({ error: 'Failed to fetch all blood requests.' });
  }
});

// POST /api/requests — create a request
router.post('/', authenticate, async (req, res) => {
  try {
    const { blood_group, units_needed, hospital_name, city, urgency, description } = req.body;

    if (!blood_group || !hospital_name || !city) {
      return res.status(400).json({ error: 'Blood group, hospital name, and city are required.' });
    }

    const result = await pool.query(
      `INSERT INTO blood_requests (requested_by, blood_group, units_needed, hospital_name, city, urgency, description)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [req.user.id, blood_group, units_needed || 1, hospital_name, city, urgency || 'medium', description || null]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('Create request error:', err);
    res.status(500).json({ error: 'Failed to create blood request.' });
  }
});

// PUT /api/requests/:id — update request (owner or admin)
router.put('/:id', authenticate, async (req, res) => {
  try {
    const requestId = parseInt(req.params.id);

    // Check ownership
    const existing = await pool.query('SELECT * FROM blood_requests WHERE id = $1', [requestId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Blood request not found.' });
    }

    if (req.user.role !== 'admin' && existing.rows[0].requested_by !== req.user.id) {
      return res.status(403).json({ error: 'You can only update your own requests.' });
    }

    const { blood_group, units_needed, hospital_name, city, urgency, description } = req.body;

    const result = await pool.query(
      `UPDATE blood_requests SET
        blood_group = COALESCE($1, blood_group),
        units_needed = COALESCE($2, units_needed),
        hospital_name = COALESCE($3, hospital_name),
        city = COALESCE($4, city),
        urgency = COALESCE($5, urgency),
        description = COALESCE($6, description),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $7
      RETURNING *`,
      [blood_group, units_needed, hospital_name, city, urgency, description, requestId]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Update request error:', err);
    res.status(500).json({ error: 'Failed to update blood request.' });
  }
});

// DELETE /api/requests/:id — delete (owner or admin)
router.delete('/:id', authenticate, async (req, res) => {
  try {
    const requestId = parseInt(req.params.id);

    const existing = await pool.query('SELECT * FROM blood_requests WHERE id = $1', [requestId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Blood request not found.' });
    }

    if (req.user.role !== 'admin' && existing.rows[0].requested_by !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own requests.' });
    }

    await pool.query('DELETE FROM blood_requests WHERE id = $1', [requestId]);
    res.json({ message: 'Blood request deleted successfully.' });
  } catch (err) {
    console.error('Delete request error:', err);
    res.status(500).json({ error: 'Failed to delete blood request.' });
  }
});

// PATCH /api/requests/:id/status — change status
router.patch('/:id/status', authenticate, async (req, res) => {
  try {
    const requestId = parseInt(req.params.id);
    const { status } = req.body;

    if (!status || !['open', 'fulfilled', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Valid status required: open, fulfilled, or cancelled.' });
    }

    const existing = await pool.query('SELECT * FROM blood_requests WHERE id = $1', [requestId]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Blood request not found.' });
    }

    if (req.user.role !== 'admin' && existing.rows[0].requested_by !== req.user.id) {
      return res.status(403).json({ error: 'You can only change status of your own requests.' });
    }

    // Inventory sync logic
    console.log('PATCH STATUS:', status, 'EXISTING:', existing.rows[0].status, 'BLOOD_GROUP:', existing.rows[0].blood_group, 'UNITS:', existing.rows[0].units_needed);
    if (status === 'fulfilled' && existing.rows[0].status !== 'fulfilled') {
      console.log('EXECUTING INVENTORY DEDUCTION!');
      const updateInv = await pool.query(
        'UPDATE blood_inventory SET units_available = GREATEST(0, units_available - $1), last_updated = CURRENT_TIMESTAMP WHERE blood_group = $2 RETURNING *',
        [existing.rows[0].units_needed, existing.rows[0].blood_group]
      );
      console.log('UPDATE INV RESULT:', updateInv.rows);
    } else if (existing.rows[0].status === 'fulfilled' && status !== 'fulfilled') {
      await pool.query(
        'UPDATE blood_inventory SET units_available = units_available + $1, last_updated = CURRENT_TIMESTAMP WHERE blood_group = $2',
        [existing.rows[0].units_needed, existing.rows[0].blood_group]
      );
    }

    const result = await pool.query(
      'UPDATE blood_requests SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 RETURNING *',
      [status, requestId]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Update status error:', err);
    res.status(500).json({ error: 'Failed to update request status.' });
  }
});

module.exports = router;
