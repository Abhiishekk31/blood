const express = require('express');
const pool = require('../db/pool');
const { authenticate, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// GET /api/users — admin only, list all users
router.get('/', authenticate, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, email, role, blood_group, phone, city, last_donated_at, created_at FROM users ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('List users error:', err);
    res.status(500).json({ error: 'Failed to fetch users.' });
  }
});

// PUT /api/users/:id — update profile (own or admin)
router.put('/:id', authenticate, async (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    // Users can only update their own profile, admin can update anyone
    if (req.user.role !== 'admin' && req.user.id !== userId) {
      return res.status(403).json({ error: 'You can only update your own profile.' });
    }

    const { name, blood_group, phone, city } = req.body;

    const result = await pool.query(
      `UPDATE users SET
        name = COALESCE($1, name),
        blood_group = COALESCE($2, blood_group),
        phone = COALESCE($3, phone),
        city = COALESCE($4, city)
      WHERE id = $5
      RETURNING id, name, email, role, blood_group, phone, city, last_donated_at, created_at`,
      [name, blood_group, phone, city, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('Update user error:', err);
    res.status(500).json({ error: 'Failed to update user.' });
  }
});

// DELETE /api/users/:id — admin only
router.delete('/:id', authenticate, requireAdmin, async (req, res) => {
  try {
    const userId = parseInt(req.params.id);
    const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [userId]);

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    res.json({ message: 'User deleted successfully.' });
  } catch (err) {
    console.error('Delete user error:', err);
    res.status(500).json({ error: 'Failed to delete user.' });
  }
});

module.exports = router;
