import mongoose from 'mongoose';

const examMarkSchema = new mongoose.Schema(
  {
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    subject: { type: String, required: true, trim: true },
    examTitle: { type: String, default: 'Mid-Term Exam', trim: true },
    maxMarks: { type: Number, required: true, min: 1 },
    obtainedMarks: { type: Number, required: true, min: 0 },
    grade: { type: String, required: true, trim: true },
  },
  { timestamps: true }
);

export default mongoose.model('ExamMark', examMarkSchema);
