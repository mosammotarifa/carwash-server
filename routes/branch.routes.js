const express = require("express");
const {
  createBranch,
  getAllBranches,
  getNearbyBranches,
  getBranchById,
  updateBranch,
  updateBranchStatus,
  deleteBranch,
  getBranchServices,
  upsertBranchService,
  updateBranchService,
  removeBranchService,
  setBranchAvailability,
  getBranchAvailability,
  getBranchAvailableDates,
} = require("../controllers/branch.controllers");
const {
  verifyToken,
  verifyRole,
  verifyBranchOwnership,
  optionalAuth,
} = require("../middlewares/auth.middleware");
const {
  validateCreateBranch,
  validateUpdateBranch,
  validateBranchStatus,
  validateNearbyQuery,
  validateUpsertBranchService,
  validateUpdateBranchService,
  validateAvailability,
} = require("../middlewares/branch.validation");
const { ROLES } = require("../utils/constants");

const branchRouter = express.Router();

// Static routes before parameterized :id routes
branchRouter.get("/nearby", validateNearbyQuery, getNearbyBranches);

// Branch CRUD & status
branchRouter.get("/", optionalAuth, getAllBranches);
branchRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateCreateBranch,
  createBranch,
);
branchRouter.get("/:id", optionalAuth, getBranchById);
branchRouter.patch(
  "/:id",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  verifyBranchOwnership,
  validateUpdateBranch,
  updateBranch,
);
branchRouter.patch(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateBranchStatus,
  updateBranchStatus,
);
branchRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  deleteBranch,
);

// Branch-specific services
branchRouter.get("/:branchId/services", optionalAuth, getBranchServices);
branchRouter.post(
  "/:branchId/services",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  verifyBranchOwnership,
  validateUpsertBranchService,
  upsertBranchService,
);
branchRouter.patch(
  "/:branchId/services/:serviceId",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  verifyBranchOwnership,
  validateUpdateBranchService,
  updateBranchService,
);
branchRouter.delete(
  "/:branchId/services/:serviceId",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  verifyBranchOwnership,
  removeBranchService,
);

// Branch availability & operating hours
branchRouter.get("/:branchId/availability", optionalAuth, getBranchAvailability);
branchRouter.get(
  "/:branchId/available-dates",
  optionalAuth,
  getBranchAvailableDates,
);
branchRouter.put(
  "/:branchId/availability",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  verifyBranchOwnership,
  validateAvailability,
  setBranchAvailability,
);

module.exports = { branchRouter };
