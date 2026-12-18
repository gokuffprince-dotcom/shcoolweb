import mongoose from 'mongoose';

const noticeSchema = new mongoose.Schema(
  {
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: 'School', required: true, index: true },
    title: { type: String, required: true, trim: true },
    audience: { type: String, enum: ['All', 'Students'], default: 'All' },
    body: { type: String, required: true, trim: true },
    authorName: { type: String, default: 'School Admin', trim: true },
  },
  { timestamps: true }
);

export default mongoose.model('Notice', noticeSchema);
