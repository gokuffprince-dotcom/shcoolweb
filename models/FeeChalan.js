import mongoose from 'mongoose';

const feeChalanSchema = new mongoose.Schema(
  {
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true, index: true },
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    chalanNo: { type: String, required: true, unique: true, uppercase: true, trim: true },
    month: { type: String, required: true, trim: true },
    total: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, default: 0, min: 0 },
    dueDate: { type: String, required: true, trim: true },
    status: { type: String, enum: ['Pending', 'Paid', 'Overdue'], default: 'Pending' },
  },
  { timestamps: true }
);

export default mongoose.model('FeeChalan', feeChalanSchema);
