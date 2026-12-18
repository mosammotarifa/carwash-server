const express = require("express");
const {
  getAllCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
} = require("../controllers/category.controllers");
const {
  verifyToken,
  verifyRole,
  optionalAuth,
} = require("../middlewares/auth.middleware");
const {
  validateCreateCategory,
  validateUpdateCategory,
} = require("../middlewares/category.validation");
const { ROLES } = require("../utils/constants");

const categoryRouter = express.Router();

categoryRouter.get("/", optionalAuth, getAllCategories);
categoryRouter.get("/:id", optionalAuth, getCategoryById);
categoryRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  validateCreateCategory,
  createCategory,
);
categoryRouter.patch(
  "/:id",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  validateUpdateCategory,
  updateCategory,
);
categoryRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  deleteCategory,
);

module.exports = { categoryRouter };
