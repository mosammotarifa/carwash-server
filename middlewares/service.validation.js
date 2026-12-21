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

const validateService = [
  body("name").trim().notEmpty().withMessage("service name is required"),
  body("slug")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional({ values: "falsy" }).trim(),
  body("price")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.01 })
    .withMessage("Price must be greater than 0"),
  body("duration")
    .optional({ values: "falsy" })
    .isInt({ min: 1 })
    .withMessage("Duration must be at least 1 minute"),
  body("category").optional({ values: "falsy" }).trim(),
  body("categoryId")
    .optional({ values: "falsy" })
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid categoryId"),
  body("image").optional({ values: "falsy" }).trim(),
  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("isActive must be a boolean"),
  body("isAvailable")
    .optional()
    .isBoolean()
    .withMessage("isAvailable must be a boolean"),
  handleValidationErrors("Validation failed"),
];

const validateUpdateService = [
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Services name cannot be empty"),
  body("slug")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional({ values: "falsy" }).trim(),
  body("price")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.01 })
    .withMessage("price must be greater than 0"),
  body("duration")
    .optional({ values: "falsy" })
    .isInt({ min: 1 })
    .withMessage("duration must be at least 1 minute"),
  body("category").optional({ values: "falsy" }).trim(),
  body("categoryId")
    .optional({ values: "falsy" })
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid categoryId"),
  body("image").optional({ values: "falsy" }).trim(),
  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("isActive must be a boolean"),
  body("isAvailable")
    .optional()
    .isBoolean()
    .withMessage("isAvailable must be a boolean"),
  (req, res, next) => {
    if (!req.body || Object.keys(req.body).length === 0) {
      return res.status(400).send({
        success: false,
        message: "Please provide at least one field to update",
      });
    }
    next();
  },
  handleValidationErrors("validation failed"),
];

const validateServiceStatus = [
  body("isActive")
    .exists({ values: "null" })
    .withMessage("isActive is required")
    .isBoolean()
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Service status validation failed"),
];

module.exports = {
  validateService,
  validateUpdateService,
  validateServiceStatus,
};
