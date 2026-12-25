import express from "express";
import {
  createProduct,
  getMyProducts,
  getProductById,
  updateProduct,
  deleteProduct,
  getAllProducts,
  getAdminAllProducts,
  reviewProduct,
} from "../controllers/product.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";
import { requireVendorProfileStatus } from "../middlewares/vendor.middleware.js";
import { optionalAuth } from "../middlewares/optionalAuth.middleware.js";
import {
  createProductUploadUrl,
  createProductDownloadUrl,
  attachProductStorage,
  receiveLocalUpload,
  uploadLocalProductFile,
} from "../controllers/storage.controller.js";

const router = express.Router();

router.post(
  "/uploads/presign",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  createProductUploadUrl
);

router.post(
  "/uploads/local",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  receiveLocalUpload,
  uploadLocalProductFile
);

router.post(
  "/",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved"),
  createProduct
);

router.get(
  "/my-products",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved", "pending", "rejected"),
  getMyProducts
);

router.get(
  "/admin/all",
  protect,
  authorizeRoles("admin"),
  getAdminAllProducts
);

router.patch(
  "/admin/:id/review",
  protect,
  authorizeRoles("admin"),
  reviewProduct
);

router.post(
  "/:id/download-url",
  protect,
  createProductDownloadUrl
);

router.post(
  "/:id/storage",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved", "pending", "rejected"),
  attachProductStorage
);

router.get("/", getAllProducts);

router.get("/:id", optionalAuth, getProductById);

router.patch(
  "/:id",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved", "pending", "rejected"),
  updateProduct
);

router.delete(
  "/:id",
  protect,
  authorizeRoles("vendor"),
  requireVendorProfileStatus("approved", "pending", "rejected"),
  deleteProduct
);

export default router;
