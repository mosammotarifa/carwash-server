const {
  verifyToken,
  verifyRole,
  optionalAuth,
} = require("../middlewares/auth.middleware");
const express = require("express");
const { ROLES } = require("../utils/constants");
const {
  getAllServices,
  getServiceById,
  createService,
  updateService,
  updateServiceStatus,
  deleteService,
} = require("../controllers/service.controllers");
const {
  validateService,
  validateUpdateService,
  validateServiceStatus,
} = require("../middlewares/service.validation");
const { getAllCategories } = require("../controllers/category.controllers");

const serviceRouter = express.Router();

serviceRouter.get("/categories", optionalAuth, getAllCategories);
serviceRouter.get("/", optionalAuth, getAllServices);
serviceRouter.get("/:id", optionalAuth, getServiceById);
serviceRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  validateService,
  createService,
);
serviceRouter.patch(
  "/:id",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  validateUpdateService,
  updateService,
);
serviceRouter.patch(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  validateServiceStatus,
  updateServiceStatus,
);
serviceRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  deleteService,
);

module.exports = { serviceRouter };
