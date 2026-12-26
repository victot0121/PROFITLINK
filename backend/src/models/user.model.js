import mongoose from "mongoose";
import bcrypt from "bcryptjs";

const userSchema = new mongoose.Schema({
  firstName: {
    type: String,
    required: [true, "First name is required"],
    trim: true,
    maxlength: 50,
  },
  lastName: {
    type: String,
    required: [true, "Last name is required"],
    trim: true,
    maxlength: 50,
  },
  email: {
    type: String,
    required: [true, "Email is required"],
    trim: true,
    unique: true,
    lowercase: true,
    match: [
      /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
      "Please enter a valid email",
    ],
  },
  phone: {
    type: String,
    trim: true,
    default: null,
  },
   password: {
      type: String,
      required: [true, "Password is required"],
      minlength: 8,
      select: false,
    },
     role: {
      type: String,
      enum: [
        "admin",
        "vendor",
        "main_affiliate",
        "sub_affiliate",
        "third_party_affiliate",
        "customer",
      ],
      default: "customer",
    },
    status: {
      type: String,
      enum: ["pending", "active", "suspended"],
      default: "active",
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    emailVerificationTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    emailVerificationExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
    emailVerificationSentAt: {
      type: Date,
      default: null,
      select: false,
    },
    passwordResetTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    passwordResetExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },
    passwordResetSentAt: {
      type: Date,
      default: null,
      select: false,
    },
    authTokenVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },
},
{
    timestamps: true,
}

);

// Hash password before saving a new password
userSchema.pre("save", async function () {
  if (!this.isModified("password")) return;

  const salt = await bcrypt.genSalt(12);
  this.password = await bcrypt.hash(this.password, salt);
});


// Compare entered password with stored password
userSchema.methods.comparePassword = async function (enteredPassword) {
  return bcrypt.compare(enteredPassword, this.password);
};

userSchema.index({ emailVerificationTokenHash: 1 });
userSchema.index({ passwordResetTokenHash: 1 });

const User = mongoose.model("User", userSchema);

export default User;
