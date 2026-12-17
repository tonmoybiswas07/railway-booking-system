import mongoose, { Schema, type InferSchemaType } from "mongoose";
import { ROLES } from "@railway/shared";

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, required: true, default: "passenger" },
    status: {
      type: String,
      enum: ["active", "inactive", "locked"],
      required: true,
      default: "active",
    },
    lastLoginAt: { type: Date },
  },
  { timestamps: true },
);

export type UserDocument = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId };

export const UserModel = mongoose.models.User || mongoose.model("User", userSchema);

export type SafeUser = {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: (typeof ROLES)[number];
  status: "active" | "inactive" | "locked";
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
};

export function toSafeUser(user: {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  phone?: string | null;
  role: (typeof ROLES)[number];
  status: "active" | "inactive" | "locked";
  lastLoginAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}): SafeUser {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    phone: user.phone ?? undefined,
    role: user.role,
    status: user.status,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : undefined,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
