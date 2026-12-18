import mongoose from "mongoose";
import { ROLES, type Role } from "@railway/shared";
import { connectDb } from "../config/db";
import { hashPassword } from "../lib/auth";
import { UserModel } from "../models/user.model";

function readArg(flag: string): string | undefined {
  const prefix = `--${flag}=`;
  const match = process.argv.slice(2).find((arg) => arg.startsWith(prefix));
  return match ? match.slice(prefix.length).trim() : undefined;
}

async function main() {
  const email = (readArg("email") ?? process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const roleInput = (readArg("role") ?? process.env.ADMIN_ROLE ?? "super_admin").trim() as Role;
  const name = (readArg("name") ?? process.env.ADMIN_NAME ?? "RailLedger Admin").trim();
  const password = readArg("password") ?? process.env.ADMIN_PASSWORD;

  if (!email || !email.includes("@")) {
    console.error(
      "Usage: npm run make-admin -w @railway/api -- --email=admin@example.com --role=super_admin [--password=YourStrongPassword] [--name=\"Admin Name\"]",
    );
    process.exit(1);
  }

  if (!ROLES.includes(roleInput) || roleInput === "passenger") {
    console.error(`Role must be "admin" or "super_admin" (received "${roleInput}").`);
    process.exit(1);
  }

  await connectDb();

  const existing = await UserModel.findOne({ email });
  if (existing) {
    existing.role = roleInput;
    existing.status = "active";
    if (name && readArg("name")) existing.name = name;
    if (password) {
      if (password.length < 8) {
        console.error("Password must be at least 8 characters.");
        process.exit(1);
      }
      existing.passwordHash = await hashPassword(password);
    }
    await existing.save();
    console.log(`Updated existing user ${email} -> role=${existing.role}, status=${existing.status}`);
  } else {
    if (!password || password.length < 8) {
      console.error("Creating a new account requires --password=... (minimum 8 characters).");
      process.exit(1);
    }
    const passwordHash = await hashPassword(password);
    const created = await UserModel.create({
      name: name.length >= 2 ? name : "RailLedger Admin",
      email,
      passwordHash,
      role: roleInput,
      status: "active",
    });
    console.log(`Created ${created.role} account: ${created.email} (id=${created._id.toString()})`);
  }

  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error("Failed to create/promote admin:", err);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
