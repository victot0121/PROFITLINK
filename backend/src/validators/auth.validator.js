import { z } from "zod"


export const registerSchema = z.object({
  firstName: z.string().trim().min(2).max(50),

  lastName: z.string().trim().min(2).max(50),

  email: z.string().trim().email().toLowerCase(),

  phone: z.string().trim().optional(),

  password: z.string().min(8).max(128),

  confirmPassword: z.string(),
}).refine(
  (data) => data.password === data.confirmPassword,
  {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  }
).strict();

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),

  password: z.string().min(1, "Password is required"),
});

const strongPassword = z
  .string()
  .min(12)
  .max(128)
  .regex(/[a-z]/, "Password must contain a lowercase letter")
  .regex(/[A-Z]/, "Password must contain an uppercase letter")
  .regex(/[0-9]/, "Password must contain a number")
  .regex(/[^A-Za-z0-9]/, "Password must contain a special character");

export const emailAddressSchema = z
  .object({
    email: z.string().trim().email().toLowerCase(),
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: z.string().regex(/^[a-fA-F0-9]{64}$/),
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z.string().regex(/^[a-fA-F0-9]{64}$/),
    newPassword: strongPassword,
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: strongPassword,
    confirmPassword: z.string(),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });