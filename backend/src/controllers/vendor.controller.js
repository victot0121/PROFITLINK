
import mongoose from "mongoose";
import User from "../models/user.model.js";
import Vendor from "../models/vendor.model.js";
import {
  vendorRegistrationSchema,
  vendorProfileUpdateSchema,
  vendorReviewSchema,
} from "../validators/vendor.validator.js";

export const registerVendor = async (req, res, next) => {
  try {
    const parsed = vendorRegistrationSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor registration details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const data = parsed.data;

    const existingUser = await User.findOne({ email: data.email });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists.",
      });
    }

    const user = await User.create({
      firstName: data.firstName,
      lastName: data.lastName,
      email: data.email,
      password: data.password,
      role: "vendor",
      status: "active",
    });

    try {
      const vendor = await Vendor.create({
        user: user._id,
        businessName: data.businessName,
        businessEmail: data.businessEmail,
        businessPhone: data.businessPhone,
        businessAddress: data.businessAddress,
        description: data.description || "",
        website: data.website || "",
        status: "pending",
      });

      return res.status(201).json({
        success: true,
        message: "Vendor account created. Your business profile is awaiting admin approval.",
        data: {
          user: {
            id: user._id,
            firstName: user.firstName,
            lastName: user.lastName,
            email: user.email,
            role: user.role,
          },
          vendor: {
            id: vendor._id,
            businessName: vendor.businessName,
            status: vendor.status,
          },
        },
      });
    } catch (error) {
      // Avoid leaving an orphaned vendor account if profile creation fails.
      await User.deleteOne({ _id: user._id });
      throw error;
    }
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "An account with these details already exists.",
      });
    }
    next(error);
  }
};

export const getMyVendorProfile = async (req, res, next) => {
  try {
    const vendor = await Vendor.findOne({ user: req.user._id });

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: "Vendor profile not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: { vendor },
    });
  } catch (error) {
    next(error);
  }
};

export const updateMyVendorProfile = async (req, res, next) => {
  try {
    const parsed = vendorProfileUpdateSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor profile details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const vendor = await Vendor.findOne({ user: req.user._id });

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: "Vendor profile not found.",
      });
    }

    if (vendor.status === "suspended") {
      return res.status(403).json({
        success: false,
        message: "Suspended vendor profiles cannot be updated.",
      });
    }

    Object.assign(vendor, parsed.data);

    // A material profile change requires another admin review.
    if (vendor.status === "approved") {
      vendor.status = "pending";
      vendor.reviewedBy = null;
      vendor.reviewedAt = null;
    }

    await vendor.save();

    return res.status(200).json({
      success: true,
      message: "Vendor profile updated. Changes may require admin approval.",
      data: { vendor },
    });
  } catch (error) {
    next(error);
  }
};

export const getAllVendors = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 20)
    );

    const filter = {};

    if (["pending", "approved", "rejected", "suspended"].includes(req.query.status)) {
      filter.status = req.query.status;
    }

    const [vendors, total] = await Promise.all([
      Vendor.find(filter)
        .populate("user", "firstName lastName email status")
        .populate("reviewedBy", "firstName lastName email")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      Vendor.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        vendors,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

export const reviewVendor = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid vendor ID.",
      });
    }

    const parsed = vendorReviewSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid review details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const vendor = await Vendor.findById(req.params.id);

    if (!vendor) {
      return res.status(404).json({
        success: false,
        message: "Vendor not found.",
      });
    }

    vendor.status = parsed.data.status;
    vendor.rejectionReason =
      parsed.data.status === "rejected"
        ? parsed.data.rejectionReason
        : "";

    vendor.reviewedBy = req.user._id;
    vendor.reviewedAt = new Date();

    await vendor.save();

    if (vendor.user) {
      const user = await User.findById(vendor.user);

      if (user) {
        if (parsed.data.status === "approved") {
          user.role = "vendor";
          user.status = "active";
        } else if (parsed.data.status === "rejected") {
          user.role = "customer";
          user.status = "active";
        } else if (parsed.data.status === "suspended") {
          user.status = "suspended";
        }

        await user.save();
      }
    }

    return res.status(200).json({
      success: true,
      message: `Vendor ${parsed.data.status} successfully.`,
      data: { vendor },
    });
  } catch (error) {
    next(error);
  }
};
