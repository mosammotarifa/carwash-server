const express = require("express");
const {
  createBranch,
  getMyBranch,
  getAllBranches,
  getNearbyBranches,
  getBranchById,
  updateBranch,
  updateMyBranch,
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
branchRouter.get(
  "/my",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  getMyBranch,
);
branchRouter.patch(
  "/my",
  verifyToken,
  verifyRole(ROLES.BRANCH),
  validateUpdateBranch,
  updateMyBranch,
);
branchRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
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

// Branch-specific services (creation is branch-only; branch owner or admin can manage/remove)
branchRouter.get("/:branchId/services", optionalAuth, getBranchServices);
branchRouter.post(
  "/:branchId/services",
  verifyToken,
  verifyRole(ROLES.BRANCH),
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
branchRouter.put(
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
