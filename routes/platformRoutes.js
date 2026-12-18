import bcrypt from 'bcryptjs';
import express from 'express';
import mongoose from 'mongoose';
import { asCleanString, requireAuth, requireDatabase } from '../middleware/auth.js';
import FeeChalan from '../models/FeeChalan.js';
import School from '../models/School.js';
import Student from '../models/Student.js';

const router = express.Router();

router.use(requireDatabase, requireAuth(['platform']));

router.get('/overview', async (req, res) => {
  try {
    const [schools, totalStudents, paidChalans] = await Promise.all([
      School.find().select('-passwordHash').sort({ createdAt: -1 }).lean(),
      Student.countDocuments(),
      FeeChalan.countDocuments({ status: 'Paid' }),
    ]);

    const studentCounts = await Student.aggregate([
      { $group: { _id: '$schoolId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(studentCounts.map((c) => [String(c._id), c.count]));

    const enrichedSchools = schools.map((s) => ({
      ...s,
      studentCount: countMap.get(String(s._id)) || 0,
    }));

    return res.json({
      stats: {
        totalSchools: schools.length,
        activeSchools: schools.filter((s) => s.status === 'Active').length,
        totalStudents,
        paidChalans,
      },
      schools: enrichedSchools,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load platform overview.' });
  }
});

router.get('/schools', async (req, res) => {
  try {
    const schools = await School.find().select('-passwordHash').sort({ createdAt: -1 }).lean();
    const studentCounts = await Student.aggregate([
      { $group: { _id: '$schoolId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(studentCounts.map((c) => [String(c._id), c.count]));

    return res.json({
      schools: schools.map((s) => ({
        ...s,
        studentCount: countMap.get(String(s._id)) || 0,
      })),
    });
  } catch {
    return res.status(500).json({ error: 'Failed to fetch schools.' });
  }
});

router.post('/schools', async (req, res) => {
  try {
    const name = asCleanString(req.body?.name, 120);
    const city = asCleanString(req.body?.city, 80) || 'Main City';
    const principalName = asCleanString(req.body?.principalName, 100);
    const email = asCleanString(req.body?.email, 120).toLowerCase();
    const username = asCleanString(req.body?.username, 60).toLowerCase();
    const password = asCleanString(req.body?.password, 128);
    const plan = ['Starter', 'Growth', 'District'].includes(req.body?.plan)
      ? req.body.plan
      : 'Growth';

    if (!name || !principalName || !email || !username || password.length < 6) {
      return res.status(400).json({
        error: 'School name, principal, email, username, and password (min 6 chars) are required.',
      });
    }

    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (username === expectedSuperUser) {
      return res.status(409).json({ error: 'That username is reserved.' });
    }

    const [existsSchool, existsStudent] = await Promise.all([
      School.findOne({ $or: [{ email }, { username }] }).lean(),
      Student.findOne({ username }).lean(),
    ]);
    if (existsSchool || existsStudent) {
      return res.status(409).json({ error: 'Email or username is already in use.' });
    }

    const total = await School.countDocuments();
    let seq = 1001 + total;
    let schoolCode = `SCH-${seq}`;
    while (await School.exists({ schoolCode })) {
      seq += 1;
      schoolCode = `SCH-${seq}`;
    }
    const passwordHash = await bcrypt.hash(password, 10);

    const created = await School.create({
      schoolCode,
      name,
      city,
      principalName,
      email,
      username,
      passwordHash,
      plan,
      status: 'Active',
    });

    const result = created.toObject();
    delete result.passwordHash;
    result.studentCount = 0;

    return res.status(201).json({ school: result });
  } catch {
    return res.status(500).json({ error: 'Failed to create school.' });
  }
});

router.patch('/schools/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid school ID.' });
    }

    const school = await School.findById(req.params.id);
    if (!school) {
      return res.status(404).json({ error: 'School not found.' });
    }

    const name = asCleanString(req.body?.name, 120);
    const city = asCleanString(req.body?.city, 80);
    const principalName = asCleanString(req.body?.principalName, 100);
    const email = asCleanString(req.body?.email, 120).toLowerCase();
    const username = asCleanString(req.body?.username, 60).toLowerCase();
    const password = asCleanString(req.body?.password, 128);
    const plan = ['Starter', 'Growth', 'District'].includes(req.body?.plan)
      ? req.body.plan
      : school.plan;
    const status = ['Active', 'Trial', 'Suspended'].includes(req.body?.status)
      ? req.body.status
      : school.status;

    if (!name || !principalName || !email || !username) {
      return res.status(400).json({
        error: 'School name, principal name, email, and username are required.',
      });
    }

    if (password && password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (username === expectedSuperUser) {
      return res.status(409).json({ error: 'That username is reserved.' });
    }

    const [dupSchool, dupStudent] = await Promise.all([
      School.findOne({
        _id: { $ne: school._id },
        $or: [{ email }, { username }],
      }).lean(),
      Student.findOne({ username }).lean(),
    ]);
    if (dupSchool || dupStudent) {
      return res.status(409).json({ error: 'Email or username is already in use.' });
    }

    school.name = name;
    school.city = city || 'Main City';
    school.principalName = principalName;
    school.email = email;
    school.username = username;
    school.plan = plan;
    school.status = status;
    if (password) {
      school.passwordHash = await bcrypt.hash(password, 10);
    }

    await school.save();
    const studentCount = await Student.countDocuments({ schoolId: school._id });
    const result = school.toObject();
    delete result.passwordHash;
    result.studentCount = studentCount;

    return res.json({ school: result });
  } catch {
    return res.status(500).json({ error: 'Failed to update school.' });
  }
});

router.patch('/schools/:id/status', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid school ID.' });
    }
    const status = req.body?.status;
    if (!['Active', 'Trial', 'Suspended'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status value.' });
    }

    const updated = await School.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true }
    )
      .select('-passwordHash')
      .lean();

    if (!updated) {
      return res.status(404).json({ error: 'School not found.' });
    }

    return res.json({ school: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to update school status.' });
  }
});

export default router;
