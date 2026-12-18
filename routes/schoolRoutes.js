import bcrypt from 'bcryptjs';
import express from 'express';
import mongoose from 'mongoose';
import { asCleanString, requireAuth, requireDatabase } from '../middleware/auth.js';
import Attendance from '../models/Attendance.js';
import ExamMark from '../models/ExamMark.js';
import FeeChalan from '../models/FeeChalan.js';
import Notice from '../models/Notice.js';
import School from '../models/School.js';
import Student from '../models/Student.js';

const router = express.Router();

router.use(requireDatabase, requireAuth(['school']));

router.get('/overview', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const today = new Date().toISOString().slice(0, 10);

    const [totalStudents, todayAttendance, chalans, notices] = await Promise.all([
      Student.countDocuments({ schoolId }),
      Attendance.find({ schoolId, date: today }).lean(),
      FeeChalan.find({ schoolId }).populate('studentId', 'name studentId classRoom').sort({ createdAt: -1 }).lean(),
      Notice.find({ schoolId }).sort({ createdAt: -1 }).limit(5).lean(),
    ]);

    const presentToday = todayAttendance.filter((a) => a.status === 'Present').length;
    const attendancePct =
      todayAttendance.length > 0
        ? Math.round((presentToday / todayAttendance.length) * 100)
        : 0;

    const collectedFees = chalans.reduce((sum, c) => sum + (c.paidAmount || 0), 0);
    const pendingChalans = chalans.filter((c) => c.status !== 'Paid');

    return res.json({
      stats: {
        totalStudents,
        todayAttendancePct: attendancePct,
        markedTodayCount: todayAttendance.length,
        collectedFees,
        pendingFeeCount: pendingChalans.length,
      },
      pendingChalans: pendingChalans.slice(0, 5),
      notices,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load school overview.' });
  }
});

router.get('/students', async (req, res) => {
  try {
    const students = await Student.find({ schoolId: req.user.schoolId })
      .select('-passwordHash')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ students });
  } catch {
    return res.status(500).json({ error: 'Failed to load students.' });
  }
});

router.post('/students', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const schoolCode = req.user.schoolCode || 'SCH';

    const name = asCleanString(req.body?.name, 100);
    const classRoom = asCleanString(req.body?.classRoom, 50);
    const guardianName = asCleanString(req.body?.guardianName, 100);
    const guardianPhone = asCleanString(req.body?.guardianPhone, 30);
    const username = asCleanString(req.body?.username, 60).toLowerCase();
    const customStudentId = asCleanString(req.body?.studentId, 30).toUpperCase();
    const password = asCleanString(req.body?.password, 128);

    if (!name || !classRoom || !guardianName || !username || password.length < 6) {
      return res.status(400).json({
        error: 'Name, class, guardian name, student username, and password (min 6 chars) are required.',
      });
    }

    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      return res.status(400).json({
        error: 'Student username must be 3–40 characters (letters, numbers, dots, underscores).',
      });
    }

    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (username === expectedSuperUser) {
      return res.status(409).json({ error: 'That username is reserved. Please choose another.' });
    }

    const [existingStudentUser, existingSchoolUser] = await Promise.all([
      Student.findOne({ username }).lean(),
      School.findOne({ username }).lean(),
    ]);
    if (existingStudentUser || existingSchoolUser) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    const count = await Student.countDocuments({ schoolId });
    let studentId = customStudentId;
    if (!studentId) {
      let seq = 1001 + count;
      studentId = `${schoolCode}-${seq}`;
      while (await Student.exists({ schoolId, studentId })) {
        seq += 1;
        studentId = `${schoolCode}-${seq}`;
      }
    } else {
      const duplicateId = await Student.findOne({ schoolId, studentId }).lean();
      if (duplicateId) {
        return res.status(409).json({ error: 'That Student ID already exists in your school.' });
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const created = await Student.create({
      schoolId,
      schoolCode,
      studentId,
      username,
      passwordHash,
      name,
      classRoom,
      guardianName,
      guardianPhone,
    });

    const result = created.toObject();
    delete result.passwordHash;
    return res.status(201).json({ student: result });
  } catch {
    return res.status(500).json({ error: 'Failed to create student.' });
  }
});

router.patch('/students/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid student ID.' });
    }

    const schoolId = req.user.schoolId;
    const student = await Student.findOne({ _id: req.params.id, schoolId });
    if (!student) {
      return res.status(404).json({ error: 'Student not found.' });
    }

    const name = asCleanString(req.body?.name, 100);
    const classRoom = asCleanString(req.body?.classRoom, 50);
    const guardianName = asCleanString(req.body?.guardianName, 100);
    const guardianPhone = asCleanString(req.body?.guardianPhone, 30);
    const username = asCleanString(req.body?.username, 60).toLowerCase();
    const customStudentId = asCleanString(req.body?.studentId, 30).toUpperCase();
    const password = asCleanString(req.body?.password, 128);
    const status = ['Active', 'Inactive'].includes(req.body?.status)
      ? req.body.status
      : student.status;

    if (!name || !classRoom || !guardianName || !username) {
      return res.status(400).json({
        error: 'Name, class, guardian name, and student username are required.',
      });
    }

    if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
      return res.status(400).json({
        error: 'Student username must be 3–40 characters (letters, numbers, dots, underscores).',
      });
    }

    if (password && password.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters.' });
    }

    const expectedSuperUser = (process.env.SUPER_ADMIN_USERNAME || 'admin').trim().toLowerCase();
    if (username === expectedSuperUser) {
      return res.status(409).json({ error: 'That username is reserved. Please choose another.' });
    }

    const [existingStudentUser, existingSchoolUser] = await Promise.all([
      Student.findOne({ _id: { $ne: student._id }, username }).lean(),
      School.findOne({ username }).lean(),
    ]);
    if (existingStudentUser || existingSchoolUser) {
      return res.status(409).json({ error: 'That username is already taken.' });
    }

    if (customStudentId && customStudentId !== student.studentId) {
      const duplicateId = await Student.findOne({
        _id: { $ne: student._id },
        schoolId,
        studentId: customStudentId,
      }).lean();
      if (duplicateId) {
        return res.status(409).json({ error: 'That Student ID already exists in your school.' });
      }
      student.studentId = customStudentId;
    }

    student.name = name;
    student.classRoom = classRoom;
    student.guardianName = guardianName;
    student.guardianPhone = guardianPhone;
    student.username = username;
    student.status = status;
    if (password) {
      student.passwordHash = await bcrypt.hash(password, 10);
    }

    await student.save();
    const result = student.toObject();
    delete result.passwordHash;
    return res.json({ student: result });
  } catch {
    return res.status(500).json({ error: 'Failed to update student.' });
  }
});

router.delete('/students/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid student ID.' });
    }
    const deleted = await Student.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Student not found.' });
    }
    await Promise.all([
      Attendance.deleteMany({ studentId: deleted._id, schoolId: req.user.schoolId }),
      FeeChalan.deleteMany({ studentId: deleted._id, schoolId: req.user.schoolId }),
      ExamMark.deleteMany({ studentId: deleted._id, schoolId: req.user.schoolId }),
    ]);
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to remove student.' });
  }
});

router.get('/attendance', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const date = asCleanString(req.query.date, 20) || new Date().toISOString().slice(0, 10);
    const classRoom = asCleanString(req.query.classRoom, 50);

    const studentFilter = { schoolId };
    if (classRoom && classRoom !== 'All') {
      studentFilter.classRoom = classRoom;
    }

    const [students, logs] = await Promise.all([
      Student.find(studentFilter).select('-passwordHash').sort({ studentId: 1 }).lean(),
      Attendance.find({ schoolId, date }).lean(),
    ]);

    const logMap = new Map(logs.map((l) => [String(l.studentId), l.status]));
    const rows = students.map((s) => ({
      ...s,
      attendanceStatus: logMap.get(String(s._id)) || 'Present',
    }));

    return res.json({ date, rows });
  } catch {
    return res.status(500).json({ error: 'Failed to load attendance sheet.' });
  }
});

router.post('/attendance', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const date = asCleanString(req.body?.date, 20);
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

    if (!date || entries.length === 0) {
      return res.status(400).json({ error: 'Date and attendance entries are required.' });
    }

    const validIds = entries
      .map((e) => e.studentId)
      .filter((id) => mongoose.isValidObjectId(id));

    const ownedStudents = await Student.find({
      _id: { $in: validIds },
      schoolId,
    }).lean();
    const ownedMap = new Map(ownedStudents.map((s) => [String(s._id), s]));

    const ops = [];
    for (const item of entries) {
      const student = ownedMap.get(String(item.studentId));
      if (!student) continue;
      const status = ['Present', 'Absent', 'Late'].includes(item.status)
        ? item.status
        : 'Present';
      ops.push({
        updateOne: {
          filter: { studentId: student._id, date },
          update: {
            $set: {
              schoolId,
              studentId: student._id,
              classRoom: student.classRoom,
              date,
              status,
            },
          },
          upsert: true,
        },
      });
    }

    if (ops.length > 0) {
      await Attendance.bulkWrite(ops);
    }

    return res.json({ ok: true, savedCount: ops.length });
  } catch {
    return res.status(500).json({ error: 'Failed to save attendance.' });
  }
});

router.get('/fees', async (req, res) => {
  try {
    const chalans = await FeeChalan.find({ schoolId: req.user.schoolId })
      .populate('studentId', 'name studentId classRoom')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ chalans });
  } catch {
    return res.status(500).json({ error: 'Failed to load fee chalans.' });
  }
});

router.post('/fees', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const studentObjId = req.body?.studentId;
    const month = asCleanString(req.body?.month, 40) || 'Current Month';
    const dueDate = asCleanString(req.body?.dueDate, 30) || '10th of Month';
    const total = Number(req.body?.total);

    if (!mongoose.isValidObjectId(studentObjId) || Number.isNaN(total) || total <= 0) {
      return res.status(400).json({ error: 'Valid student and fee amount are required.' });
    }

    const student = await Student.findOne({ _id: studentObjId, schoolId }).lean();
    if (!student) {
      return res.status(404).json({ error: 'Student not found in your school.' });
    }

    const schoolCode = req.user.schoolCode || 'SCH';
    const count = await FeeChalan.countDocuments({ schoolId });
    let seq = 101 + count;
    let chalanNo = `CHL-${schoolCode}-${seq}`;
    while (await FeeChalan.exists({ schoolId, chalanNo })) {
      seq += 1;
      chalanNo = `CHL-${schoolCode}-${seq}`;
    }

    const created = await FeeChalan.create({
      schoolId,
      studentId: student._id,
      chalanNo,
      month,
      total,
      paidAmount: 0,
      dueDate,
      status: 'Pending',
    });

    const populated = await FeeChalan.findById(created._id)
      .populate('studentId', 'name studentId classRoom')
      .lean();

    return res.status(201).json({ chalan: populated });
  } catch {
    return res.status(500).json({ error: 'Failed to generate fee chalan.' });
  }
});

router.patch('/fees/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid chalan ID.' });
    }
    const chalan = await FeeChalan.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!chalan) {
      return res.status(404).json({ error: 'Fee chalan not found.' });
    }

    const month = asCleanString(req.body?.month, 40) || chalan.month;
    const dueDate = asCleanString(req.body?.dueDate, 30) || chalan.dueDate;
    const total = Number(req.body?.total);
    if (Number.isNaN(total) || total <= 0) {
      return res.status(400).json({ error: 'Valid fee amount is required.' });
    }

    const nextStatus = ['Pending', 'Paid', 'Overdue'].includes(req.body?.status)
      ? req.body.status
      : chalan.status;

    chalan.month = month;
    chalan.dueDate = dueDate;
    chalan.total = total;
    chalan.status = nextStatus;
    chalan.paidAmount = nextStatus === 'Paid' ? total : 0;
    await chalan.save();

    const populated = await FeeChalan.findById(chalan._id)
      .populate('studentId', 'name studentId classRoom')
      .lean();
    return res.json({ chalan: populated });
  } catch {
    return res.status(500).json({ error: 'Failed to update fee chalan.' });
  }
});

router.delete('/fees/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid chalan ID.' });
    }
    const deleted = await FeeChalan.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Fee chalan not found.' });
    }
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to delete fee chalan.' });
  }
});

router.patch('/fees/:id/pay', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid chalan ID.' });
    }
    const chalan = await FeeChalan.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!chalan) {
      return res.status(404).json({ error: 'Fee chalan not found.' });
    }
    chalan.paidAmount = chalan.total;
    chalan.status = 'Paid';
    await chalan.save();

    const populated = await FeeChalan.findById(chalan._id)
      .populate('studentId', 'name studentId classRoom')
      .lean();
    return res.json({ chalan: populated });
  } catch {
    return res.status(500).json({ error: 'Failed to update chalan payment.' });
  }
});

router.get('/marks', async (req, res) => {
  try {
    const marks = await ExamMark.find({ schoolId: req.user.schoolId })
      .populate('studentId', 'name studentId classRoom')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ marks });
  } catch {
    return res.status(500).json({ error: 'Failed to load exam marks.' });
  }
});

router.post('/marks', async (req, res) => {
  try {
    const schoolId = req.user.schoolId;
    const studentObjId = req.body?.studentId;
    const subject = asCleanString(req.body?.subject, 80);
    const examTitle = asCleanString(req.body?.examTitle, 80) || 'Term Exam';
    const maxMarks = Number(req.body?.maxMarks) || 100;
    const obtainedMarks = Number(req.body?.obtainedMarks);

    if (
      !mongoose.isValidObjectId(studentObjId) ||
      !subject ||
      maxMarks <= 0 ||
      Number.isNaN(obtainedMarks) ||
      obtainedMarks < 0 ||
      obtainedMarks > maxMarks
    ) {
      return res.status(400).json({ error: 'Valid student, subject, and marks are required.' });
    }

    const student = await Student.findOne({ _id: studentObjId, schoolId }).lean();
    if (!student) {
      return res.status(404).json({ error: 'Student not found in your school.' });
    }

    const pct = (obtainedMarks / maxMarks) * 100;
    const grade =
      pct >= 90 ? 'A+' : pct >= 80 ? 'A' : pct >= 70 ? 'B' : pct >= 60 ? 'C' : pct >= 50 ? 'D' : 'F';

    const created = await ExamMark.create({
      schoolId,
      studentId: student._id,
      subject,
      examTitle,
      maxMarks,
      obtainedMarks,
      grade,
    });

    const populated = await ExamMark.findById(created._id)
      .populate('studentId', 'name studentId classRoom')
      .lean();
    return res.status(201).json({ mark: populated });
  } catch {
    return res.status(500).json({ error: 'Failed to save exam mark.' });
  }
});

router.patch('/marks/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid mark ID.' });
    }
    const mark = await ExamMark.findOne({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!mark) {
      return res.status(404).json({ error: 'Exam mark not found.' });
    }

    const subject = asCleanString(req.body?.subject, 80);
    const examTitle = asCleanString(req.body?.examTitle, 80) || mark.examTitle;
    const maxMarks = Number(req.body?.maxMarks) || mark.maxMarks;
    const obtainedMarks = Number(req.body?.obtainedMarks);

    if (
      !subject ||
      maxMarks <= 0 ||
      Number.isNaN(obtainedMarks) ||
      obtainedMarks < 0 ||
      obtainedMarks > maxMarks
    ) {
      return res.status(400).json({ error: 'Valid subject and marks are required.' });
    }

    const pct = (obtainedMarks / maxMarks) * 100;
    const grade =
      pct >= 90 ? 'A+' : pct >= 80 ? 'A' : pct >= 70 ? 'B' : pct >= 60 ? 'C' : pct >= 50 ? 'D' : 'F';

    mark.subject = subject;
    mark.examTitle = examTitle;
    mark.maxMarks = maxMarks;
    mark.obtainedMarks = obtainedMarks;
    mark.grade = grade;
    await mark.save();

    const populated = await ExamMark.findById(mark._id)
      .populate('studentId', 'name studentId classRoom')
      .lean();
    return res.json({ mark: populated });
  } catch {
    return res.status(500).json({ error: 'Failed to update exam mark.' });
  }
});

router.delete('/marks/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid mark ID.' });
    }
    const deleted = await ExamMark.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Exam mark not found.' });
    }
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to delete exam mark.' });
  }
});

router.get('/notices', async (req, res) => {
  try {
    const notices = await Notice.find({ schoolId: req.user.schoolId })
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ notices });
  } catch {
    return res.status(500).json({ error: 'Failed to load notices.' });
  }
});

router.post('/notices', async (req, res) => {
  try {
    const title = asCleanString(req.body?.title, 150);
    const body = asCleanString(req.body?.body, 1000);
    const audience = req.body?.audience === 'Students' ? 'Students' : 'All';

    if (!title || !body) {
      return res.status(400).json({ error: 'Notice title and message are required.' });
    }

    const created = await Notice.create({
      schoolId: req.user.schoolId,
      title,
      body,
      audience,
      authorName: req.user.name,
    });

    return res.status(201).json({ notice: created });
  } catch {
    return res.status(500).json({ error: 'Failed to publish notice.' });
  }
});

router.patch('/notices/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid notice ID.' });
    }
    const title = asCleanString(req.body?.title, 150);
    const body = asCleanString(req.body?.body, 1000);
    const audience = req.body?.audience === 'Students' ? 'Students' : 'All';

    if (!title || !body) {
      return res.status(400).json({ error: 'Notice title and message are required.' });
    }

    const updated = await Notice.findOneAndUpdate(
      { _id: req.params.id, schoolId: req.user.schoolId },
      { title, body, audience },
      { new: true }
    ).lean();

    if (!updated) {
      return res.status(404).json({ error: 'Notice not found.' });
    }

    return res.json({ notice: updated });
  } catch {
    return res.status(500).json({ error: 'Failed to update notice.' });
  }
});

router.delete('/notices/:id', async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ error: 'Invalid notice ID.' });
    }
    const deleted = await Notice.findOneAndDelete({
      _id: req.params.id,
      schoolId: req.user.schoolId,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Notice not found.' });
    }
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'Failed to delete notice.' });
  }
});

export default router;
