import Vendor from "../models/vendor.model.js";

export const requireVendorProfileStatus = (...allowedStatuses) => {
  return async (req, res, next) => {
    try {
      const vendor = await Vendor.findOne({ user: req.user._id });

      if (!vendor) {
        return res.status(404).json({
          success: false,
          message: "Vendor profile not found.",
        });
      }

      if (!allowedStatuses.includes(vendor.status)) {
        return res.status(403).json({
          success: false,
          message: `Vendor profile must be ${allowedStatuses.join(" or ")}.`,
        });
      }

      req.vendor = vendor;
      next();
    } catch (error) {
      next(error);
    }
  };
};
