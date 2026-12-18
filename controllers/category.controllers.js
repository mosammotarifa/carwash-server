const { ObjectId } = require("mongodb");
const { getCategoryCollection } = require("../models/category.models");
const { ROLES } = require("../utils/constants");

const slugify = (text) =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const getAllCategories = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const categoryCollection = getCategoryCollection(db);

    const isPrivileged =
      req.user?.role === ROLES.ADMIN || req.user?.role === ROLES.BRANCH;
    const includeInactive =
      isPrivileged && req.query.includeInactive === "true";

    const filter = {
      ...(!includeInactive && { isActive: { $ne: false } }),
      ...(req.query.search && {
        name: { $regex: req.query.search, $options: "i" },
      }),
    };

    const categories = await categoryCollection
      .find(filter)
      .sort({ name: 1 })
      .toArray();

    res.status(200).send({
      success: true,
      message: "Categories retrieved successfully",
      data: categories,
    });
  } catch (error) {
    next(error);
  }
};

const getCategoryById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const categoryCollection = getCategoryCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid category ID",
      });
    }

    const category = await categoryCollection.findOne({ _id: new ObjectId(id) });
    if (!category) {
      return res.status(404).send({
        success: false,
        message: "Category not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Category retrieved successfully",
      data: category,
    });
  } catch (error) {
    next(error);
  }
};

const createCategory = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const categoryCollection = getCategoryCollection(db);

    const name = req.body.name.trim();
    const slug = req.body.slug
      ? req.body.slug.trim().toLowerCase()
      : slugify(name);

    const existing = await categoryCollection.findOne({ slug });
    if (existing) {
      return res.status(409).send({
        success: false,
        message: "Category already exists",
      });
    }

    const now = new Date();
    const doc = {
      name,
      slug,
      description: req.body.description ? req.body.description.trim() : "",
      image: req.body.image ? req.body.image.trim() : "",
      isActive: req.body.isActive !== undefined ? req.body.isActive : true,
      createdBy: req.user.userId,
      createdAt: now,
      updatedAt: now,
    };

    const result = await categoryCollection.insertOne(doc);
    res.status(201).send({
      success: true,
      message: "Category created successfully",
      data: { _id: result.insertedId, ...doc },
    });
  } catch (error) {
    next(error);
  }
};

const updateCategory = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const categoryCollection = getCategoryCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid category ID",
      });
    }

    const existing = await categoryCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Category not found",
      });
    }

    if (
      req.user.role !== ROLES.ADMIN &&
      existing.createdBy !== req.user.userId
    ) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only update your own categories.",
      });
    }

    const updateFields = {};
    if (req.body.name !== undefined) {
      updateFields.name = req.body.name.trim();
    }
    if (req.body.slug !== undefined) {
      const nextSlug = req.body.slug.trim().toLowerCase();
      const dup = await categoryCollection.findOne({
        slug: nextSlug,
        _id: { $ne: existing._id },
      });
      if (dup) {
        return res.status(409).send({
          success: false,
          message: "Category slug already exists",
        });
      }
      updateFields.slug = nextSlug;
    }
    if (req.body.description !== undefined) {
      updateFields.description = req.body.description.trim();
    }
    if (req.body.image !== undefined) {
      updateFields.image = req.body.image.trim();
    }
    if (req.body.isActive !== undefined) {
      updateFields.isActive = req.body.isActive;
    }
    updateFields.updatedAt = new Date();

    const updated = await categoryCollection.findOneAndUpdate(
      { _id: existing._id },
      { $set: updateFields },
      { returnDocument: "after" },
    );

    res.status(200).send({
      success: true,
      message: "Category updated successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const deleteCategory = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const categoryCollection = getCategoryCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid category ID",
      });
    }

    const existing = await categoryCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Category not found",
      });
    }

    if (
      req.user.role !== ROLES.ADMIN &&
      existing.createdBy !== req.user.userId
    ) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only delete your own categories.",
      });
    }

    await categoryCollection.deleteOne({ _id: existing._id });
    res.status(200).send({
      success: true,
      message: "Category deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
};
