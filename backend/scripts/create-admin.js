import dotenv from "dotenv";
import dns from "node:dns";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { z } from "zod";

import User from "../src/models/user.model.js";

const envPath = fileURLToPath(new URL("../src/.env", import.meta.url));
dotenv.config({ path: envPath });
dns.setServers(["1.1.1.1", "8.8.8.8"]);

const adminSchema = z.object({
  firstName: z.string().trim().min(2).max(50),
  lastName: z.string().trim().min(2).max(50),
  email: z.string().trim().email().toLowerCase(),
  password: z
    .string()
    .min(12, "ADMIN_PASSWORD must be at least 12 characters")
    .max(128)
    .regex(/[a-z]/, "ADMIN_PASSWORD must contain a lowercase letter")
    .regex(/[A-Z]/, "ADMIN_PASSWORD must contain an uppercase letter")
    .regex(/[0-9]/, "ADMIN_PASSWORD must contain a number")
    .regex(/[^A-Za-z0-9]/, "ADMIN_PASSWORD must contain a special character"),
});

const main = async () => {
  let connected = false;
  let claimedProvisioningLock = false;
  let provisioningSucceeded = false;
  let provisioningLockCollection;

  try {
    if (!process.env.MONGODB_URI) {
      throw new Error("MONGODB_URI is not configured.");
    }

    const requiredEnvironment = {
      ADMIN_FIRST_NAME: process.env.ADMIN_FIRST_NAME,
      ADMIN_LAST_NAME: process.env.ADMIN_LAST_NAME,
      ADMIN_EMAIL: process.env.ADMIN_EMAIL,
      ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    };

    const missing = Object.entries(requiredEnvironment)
      .filter(([, value]) => !value?.trim())
      .map(([name]) => name);

    if (missing.length > 0) {
      throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
    }

    const admin = adminSchema.parse({
      firstName: requiredEnvironment.ADMIN_FIRST_NAME,
      lastName: requiredEnvironment.ADMIN_LAST_NAME,
      email: requiredEnvironment.ADMIN_EMAIL,
      password: requiredEnvironment.ADMIN_PASSWORD,
    });

    await mongoose.connect(process.env.MONGODB_URI);
    connected = true;

    const existingAdmin = await User.findOne({ role: "admin" }).select("_id");
    if (existingAdmin) {
      console.error("Initial administrator provisioning refused: an administrator already exists.");
      process.exitCode = 1;
      return;
    }

    const existingUser = await User.findOne({ email: admin.email }).select("_id");
    if (existingUser) {
      console.error("Administrator provisioning refused: this email is already registered.");
      process.exitCode = 1;
      return;
    }

    provisioningLockCollection = mongoose.connection.collection("admin_provisioning");
    await provisioningLockCollection.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0 }
    );

    try {
      await provisioningLockCollection.insertOne({
        _id: "initial_admin",
        claimedAt: new Date(),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      });
      claimedProvisioningLock = true;
    } catch (error) {
      if (error?.code === 11000) {
        console.error("Initial administrator provisioning is already in progress or reserved.");
        process.exitCode = 1;
        return;
      }
      throw error;
    }

    await User.create({
      firstName: admin.firstName,
      lastName: admin.lastName,
      email: admin.email,
      password: admin.password,
      role: "admin",
      status: "active",
    });

    provisioningSucceeded = true;
    console.log("Initial administrator account created successfully.");
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error(`Invalid administrator configuration: ${error.issues[0].message}`);
    } else if (error?.code === 11000) {
      console.error("Administrator provisioning refused because the account conflicts with existing data.");
    } else {
      console.error("Administrator provisioning failed.");
    }
    process.exitCode = 1;
  } finally {
    if (claimedProvisioningLock && !provisioningSucceeded && provisioningLockCollection) {
      await provisioningLockCollection.deleteOne({ _id: "initial_admin" }).catch(() => {});
    }

    if (connected || mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => {});
    }
  }
};

await main();
