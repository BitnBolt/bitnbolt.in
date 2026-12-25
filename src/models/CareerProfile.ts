import mongoose from 'mongoose';

export interface CareerProject {
  name: string;
  role: string;
  url: string;
  tech: string;
  description: string;
}

export interface CareerEducation {
  school: string;
  degree: string;
  field: string;
  start: string;
  end: string;
  details: string;
}

export interface CareerExperience {
  organization: string;
  role: string;
  start: string;
  end: string;
  details: string;
}

export interface CareerCertification {
  name: string;
  issuer: string;
  year: string;
  url: string;
}

export interface ICareerProfile extends mongoose.Document {
  userId: mongoose.Types.ObjectId;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  location: string;
  headline: string;
  bio: string;
  linkedin: string;
  github: string;
  portfolio: string;
  website: string;
  skills: string[];
  education: CareerEducation[];
  experience: CareerExperience[];
  projects: CareerProject[];
  certifications: CareerCertification[];
  languages: string;
  achievements: string;
  availability: string;
  preferredRoles: string;
  resumeUrl: string;
  resumeFileName: string;
  profileComplete: boolean;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const careerProfileSchema = new mongoose.Schema<ICareerProfile>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    email: { type: String, required: true, lowercase: true, trim: true, index: true },
    firstName: { type: String, default: '' },
    lastName: { type: String, default: '' },
    phone: { type: String, default: '' },
    location: { type: String, default: '' },
    headline: { type: String, default: '' },
    bio: { type: String, default: '' },
    linkedin: { type: String, default: '' },
    github: { type: String, default: '' },
    portfolio: { type: String, default: '' },
    website: { type: String, default: '' },
    skills: { type: [String], default: [] },
    education: { type: [{ school: String, degree: String, field: String, start: String, end: String, details: String }], default: [] },
    experience: { type: [{ organization: String, role: String, start: String, end: String, details: String }], default: [] },
    projects: { type: [{ name: String, role: String, url: String, tech: String, description: String }], default: [] },
    certifications: { type: [{ name: String, issuer: String, year: String, url: String }], default: [] },
    languages: { type: String, default: '' },
    achievements: { type: String, default: '' },
    availability: { type: String, default: '' },
    preferredRoles: { type: String, default: '' },
    resumeUrl: { type: String, default: '' },
    resumeFileName: { type: String, default: '' },
    profileComplete: { type: Boolean, default: false },
    lastSeenAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export default mongoose.models.CareerProfile || mongoose.model<ICareerProfile>('CareerProfile', careerProfileSchema);
