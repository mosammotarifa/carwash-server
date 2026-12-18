const { body, validationResult } = require("express-validator");

const handleValidationErrors = (message) => (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).send({
      success: false,
      message,
      errors: errors.array(),
    });
  }
  next();
};

const validateCreateReview = [
  body("bookingId")
    .trim()
    .notEmpty()
    .withMessage("bookingId is required")
    .isMongoId()
    .withMessage("Please provide a valid bookingId"),
  body("rating")
    .exists({ values: "null" })
    .withMessage("rating is required")
    .isInt({ min: 1, max: 5 })
    .withMessage("rating must be an integer between 1 and 5"),
  body("comment")
    .optional()
    .trim()
    .isLength({ max: 1000 })
    .withMessage("comment cannot exceed 1000 characters"),
  handleValidationErrors("Review validation failed"),
];

const validateReviewModeration = [
  body("isVisible")
    .exists({ values: "null" })
    .withMessage("isVisible is required")
    .isBoolean({ strict: true })
    .withMessage("isVisible must be a boolean"),
  body("moderationNote").optional().trim(),
  handleValidationErrors("Review moderation validation failed"),
];

module.exports = { validateCreateReview, validateReviewModeration };
