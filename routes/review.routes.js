const express = require("express");
const {
  createReview,
  getBranchReviews,
  getServiceReviews,
  getAllReviews,
  moderateReview,
  deleteReview,
} = require("../controllers/review.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const {
  validateCreateReview,
  validateReviewModeration,
} = require("../middlewares/review.validation");
const { ROLES } = require("../utils/constants");

const reviewRouter = express.Router();

reviewRouter.get("/branch/:branchId", getBranchReviews);
reviewRouter.get("/service/:serviceId", getServiceReviews);

reviewRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER),
  validateCreateReview,
  createReview,
);
reviewRouter.get("/", verifyToken, verifyRole(ROLES.ADMIN), getAllReviews);
reviewRouter.patch(
  "/:id/visibility",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateReviewModeration,
  moderateReview,
);
reviewRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  deleteReview,
);

module.exports = { reviewRouter };
