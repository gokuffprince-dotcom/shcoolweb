import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import express from 'express';
import {
  asCleanString,
  requireAuth,
  requireDatabase,
  signAuthToken,
} from '../middleware/auth.js';
import School from '../models/School.js';
import Student from '../models/Student.js';
import SuperAdmin from '../models/SuperAdmin.js';

const router = express.Router();

function safeCompareString(a, b) {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Check if Super Admin password is configured via .env or claimed in MongoDB
router.get('/super-admin-status', async (req, res) => {
  const envUsername = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const envPassword = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (envPassword) {
    return res.json({ configured: true, username: envUsername });
  }

  try {
    const existing = await SuperAdmin.findOne({ username: envUsername }).lean();
    return res.json({ configured: Boolean(existing), username: envUsername });
  } catch {
    return res.json({ configured: false, username: envUsername });
  }
});

// One-time bootstrap claim for Super Admin password when env password is unset
router.post('/claim-super-admin', requireDatabase, async (req, res) => {
  try {
    const envPassword = process.env.SUPER_ADMIN_PASSWORD?.trim();
    if (envPassword) {
      return res.status(400).json({ error: 'Super Admin password is already configured on the server.' });
    }

    const envUsername = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    const existing = await SuperAdmin.findOne({ username: envUsername });
    if (existing) {
      return res.status(400).json({ error: 'Super Admin account has already been set up.' });
    }

    const password = asCleanString(req.body?.password, 128);
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await SuperAdmin.create({ username: envUsername, passwordHash });

    return res.status(201).json({
      message: 'Super Admin password configured. You can now sign in.',
      username: envUsername,
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to set up Super Admin account.' });
  }
});

// School Admin self-registration (Students cannot sign up here)
router.post('/school-signup', requireDatabase, async (req, res) => {
  try {
    const name = asCleanString(req.body?.schoolName, 120);
    const city = asCleanString(req.body?.city, 80) || 'Main City';
    const principalName = asCleanString(req.body?.principalName, 100);
    const email = asCleanString(req.body?.email, 120).toLowerCase();
    const username = asCleanString(req.body?.username, 60).toLowerCase();
    const password = asCleanString(req.body?.password, 128);

    if (!name || !principalName || !email || !username || password.length < 6) {
      return res.status(400).json({
        error: 'School name, principal name, email, username, and password (min 6 chars) are required.',
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address.' });
    }

    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      return res.status(400).json({
        error: 'Username must be 3–40 characters using letters, numbers, dots, or underscores.',
      });
    }

    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (username === expectedSuperUser) {
      return res.status(409).json({ error: 'This username is reserved. Please choose another.' });
    }

    const [duplicateSchool, duplicateStudent] = await Promise.all([
      School.findOne({ $or: [{ email }, { username }] }).lean(),
      Student.findOne({ username }).lean(),
    ]);
    if (duplicateSchool || duplicateStudent) {
      return res.status(409).json({ error: 'An account with this email or username already exists.' });
    }

    const count = await School.countDocuments();
    let seq = 1001 + count;
    let schoolCode = `SCH-${seq}`;
    while (await School.exists({ schoolCode })) {
      seq += 1;
      schoolCode = `SCH-${seq}`;
    }
    const passwordHash = await bcrypt.hash(password, 10);

    const school = await School.create({
      schoolCode,
      name,
      city,
      principalName,
      email,
      username,
      passwordHash,
      plan: 'Growth',
      status: 'Active',
    });

    const userPayload = {
      role: 'school',
      id: String(school._id),
      schoolId: String(school._id),
      schoolCode: school.schoolCode,
      name: school.principalName,
      username: school.username,
      email: school.email,
      schoolName: school.name,
      roleLabel: 'School Admin',
    };

    const token = signAuthToken(userPayload);
    return res.status(201).json({ token, user: userPayload });
  } catch (err) {
    return res.status(500).json({ error: 'Could not register school account.' });
  }
});

// Unified Credential-Auto-Detect Login (no role selector required from frontend)
router.post('/login', requireDatabase, async (req, res) => {
  try {
    const identifier = asCleanString(req.body?.identifier, 120);
    const password = asCleanString(req.body?.password, 128);

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Username/ID/Email and password are required.' });
    }

    const lookupLower = identifier.toLowerCase();
    const lookupUpper = identifier.toUpperCase();

    // 1. Check Super Admin account
    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (lookupLower === expectedSuperUser) {
      const envPassword = process.env.SUPER_ADMIN_PASSWORD?.trim();
      let validSuper = false;

      if (envPassword) {
        validSuper = safeCompareString(password, envPassword);
      } else {
        const superAdmin = await SuperAdmin.findOne({ username: expectedSuperUser });
        if (!superAdmin) {
          return res.status(409).json({
            error: 'Super Admin password not configured yet. Please complete first-time setup.',
            needsSetup: true,
          });
        }
        validSuper = await bcrypt.compare(password, superAdmin.passwordHash);
      }

      if (validSuper) {
        const userPayload = {
          role: 'platform',
          id: 'super-admin',
          username: expectedSuperUser,
          name: 'Platform Super Admin',
          roleLabel: 'Super Admin',
        };
        return res.json({ token: signAuthToken(userPayload), user: userPayload });
      }
    }

    // 2. Check School Admin accounts
    const schools = await School.find({
      $or: [{ username: lookupLower }, { email: lookupLower }, { schoolCode: lookupUpper }],
    });

    for (const school of schools) {
      const validSchool = await bcrypt.compare(password, school.passwordHash);
      if (validSchool) {
        if (school.status === 'Suspended') {
          return res.status(403).json({
            error: 'This school account is suspended. Contact Super Admin.',
          });
        }

        const userPayload = {
          role: 'school',
          id: String(school._id),
          schoolId: String(school._id),
          schoolCode: school.schoolCode,
          name: school.principalName,
          username: school.username,
          email: school.email,
          schoolName: school.name,
          roleLabel: 'School Admin',
        };
        return res.json({ token: signAuthToken(userPayload), user: userPayload });
      }
    }

    // 3. Check Student accounts
    const students = await Student.find({
      $or: [{ username: lookupLower }, { studentId: lookupUpper }],
    });

    for (const student of students) {
      const validStudent = await bcrypt.compare(password, student.passwordHash);
      if (validStudent) {
        if (student.status === 'Inactive') {
          return res.status(403).json({
            error: 'Student account is inactive. Contact your school.',
          });
        }

        const school = await School.findById(student.schoolId).lean();
        if (school?.status === 'Suspended') {
          return res.status(403).json({
            error: 'Your school account is currently suspended.',
          });
        }

        const userPayload = {
          role: 'student',
          id: String(student._id),
          schoolId: String(student.schoolId),
          schoolCode: student.schoolCode,
          schoolName: school?.name || 'Partner School',
          studentId: student.studentId,
          username: student.username,
          name: student.name,
          classRoom: student.classRoom,
          roleLabel: 'Student Portal',
        };
        return res.json({ token: signAuthToken(userPayload), user: userPayload });
      }
    }

    return res.status(401).json({ error: 'Invalid username, ID, email, or password.' });
  } catch (err) {
    return res.status(500).json({ error: 'Login failed due to a server error.' });
  }
});

router.get('/me', requireAuth(), (req, res) => {
  return res.json({ user: req.user });
});

export default router;
