import mongoose from "mongoose";
import Category from "../models/category.model.js";
import {
  createCategorySchema,
  updateCategorySchema,
} from "../validators/category.validator.js";

const createSlug = (name) =>
  name
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const createCategory = async (req, res, next) => {
  try {
    const parsed = createCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid category details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const category = await Category.create({
      name: parsed.data.name,
      slug: createSlug(parsed.data.name),
      description: parsed.data.description || "",
      isActive: true,
    });

    return res.status(201).json({
      success: true,
      data: { category },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with these details already exists.",
      });
    }
    next(error);
  }
};

export const listActiveCategories = async (req, res) => {
  const categories = await Category.find({ isActive: true })
    .sort({ name: 1 })
    .select("name slug description");

  return res.status(200).json({
    success: true,
    data: { categories },
  });
};

export const updateCategory = async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category ID.",
      });
    }

    const parsed = updateCategorySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        message: "Invalid category details.",
        errors: parsed.error.issues.map((issue) => ({
          field: issue.path.join("."),
          message: issue.message,
        })),
      });
    }

    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({
        success: false,
        message: "Category not found.",
      });
    }

    if (parsed.data.name) {
      parsed.data.slug = createSlug(parsed.data.name);
    }

    Object.assign(category, parsed.data);
    await category.save();

    return res.status(200).json({
      success: true,
      data: { category },
    });
  } catch (error) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A category with these details already exists.",
      });
    }
    next(error);
  }
};
