import express from "express";
import {
  createCategory,
  listActiveCategories,
  updateCategory,
} from "../controllers/category.controller.js";
import { protect } from "../middlewares/auth.middleware.js";
import { authorizeRoles } from "../middlewares/role.middleware.js";

const router = express.Router();

router.get("/", listActiveCategories);
router.post("/", protect, authorizeRoles("admin"), createCategory);
router.patch("/:id", protect, authorizeRoles("admin"), updateCategory);

export default router;
