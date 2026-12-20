// Read-only lists for the pickers. Users and services are created by the seed script only.
const { Router } = require('express');
const User = require('../models/User');
const Service = require('../models/Service');

const router = Router();

router.get('/users', async (req, res) => {
  res.json(await User.find().sort({ name: 1 }).select('name email').lean());
});

router.get('/services', async (req, res) => {
  res.json(await Service.find().sort({ name: 1 }).select('name').lean());
});

module.exports = router;
