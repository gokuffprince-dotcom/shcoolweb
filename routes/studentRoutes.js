import express from 'express';
import { requireAuth, requireDatabase } from '../middleware/auth.js';
import Attendance from '../models/Attendance.js';
import ExamMark from '../models/ExamMark.js';
import FeeChalan from '../models/FeeChalan.js';
import Notice from '../models/Notice.js';
import School from '../models/School.js';
import Student from '../models/Student.js';

const router = express.Router();

router.use(requireDatabase, requireAuth(['student']));

router.get('/dashboard', async (req, res) => {
  try {
    const studentObjId = req.user.id;
    const schoolId = req.user.schoolId;

    const [student, school, attendance, marks, chalans, notices] = await Promise.all([
      Student.findOne({ _id: studentObjId, schoolId }).select('-passwordHash').lean(),
      School.findById(schoolId).select('name schoolCode city').lean(),
      Attendance.find({ studentId: studentObjId, schoolId }).sort({ date: -1 }).lean(),
      ExamMark.find({ studentId: studentObjId, schoolId }).sort({ createdAt: -1 }).lean(),
      FeeChalan.find({ studentId: studentObjId, schoolId }).sort({ createdAt: -1 }).lean(),
      Notice.find({ schoolId }).sort({ createdAt: -1 }).limit(5).lean(),
    ]);

    if (!student) {
      return res.status(404).json({ error: 'Student profile not found.' });
    }

    const presentDays = attendance.filter((a) => a.status === 'Present').length;
    const attendancePct =
      attendance.length > 0 ? Math.round((presentDays / attendance.length) * 100) : 100;

    const avgMarksPct =
      marks.length > 0
        ? Math.round(
            marks.reduce(
              (sum, m) => sum + (m.maxMarks > 0 ? (m.obtainedMarks / m.maxMarks) * 100 : 0),
              0
            ) / marks.length
          )
        : 0;

    const pendingFeeCount = chalans.filter((c) => c.status !== 'Paid').length;

    return res.json({
      student,
      school,
      stats: {
        attendancePct,
        totalMarkedDays: attendance.length,
        avgMarksPct,
        pendingFeeCount,
      },
      attendance,
      marks,
      chalans,
      notices,
    });
  } catch {
    return res.status(500).json({ error: 'Failed to load student dashboard.' });
  }
});

export default router;
